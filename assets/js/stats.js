/* The measurements: lag and coverage of each sweep (one track, or one per split-ear
   stream), the manual and all-at-once figures, and the stats grid and turning readout on
   the page. */

import { Engine } from './engine.js';
import { PictureShift } from './imager.js';
import { Motion, selfMotion, TURN_WORDS, TurnState } from './motion.js';
import { modeHidden, noSweep, Scanner, splitHidden, viewDegrees } from './scanner.js';
import { ScanSynth } from './synth.js';
import { Settings } from './profiles.js';
import { $, FOV, noNegZero } from './util.js';
import { Study } from './study/tasks.js';

/* Span and field are signed along the screen: a right-to-left sweep has a negative
   field. In the world-anchored mode each column's direction is fixed at the sweep start,
   so the world covered is simply the columns' spread at that heading, and the sweep's
   real duration and its silent (out of view) columns are reported with it. */
/* One track of sweeps: Stats itself for the unsplit sweep, and Stats.streams[0] and [1]
   for the two split-ear streams, each with its own lag and coverage. */
const newTrack = () => ({
  ages: [], cols: [], scanYaw: 0, mode: 'frame', nCols: 64, w0: 0, w1: 63, t: null, dir: 1, tau: null,
  last: { lag: null, max: null, span: null, field: null, mode: 'frame', dur: null, out: 0, cut: false },
  onScan(ev) {
    if (this.ages.length) {
      this.last.lag = this.ages.reduce((a, b) => a + b, 0) / this.ages.length;
      this.last.max = Math.max(...this.ages);
    }
    if (this.cols.length > 1) {
      const n = this.nCols, az = c => (c / Math.max(1, n - 1) - 0.5) * viewDegrees();
      const f = this.cols[0], l = this.cols[this.cols.length - 1], L = this.last;
      L.mode = this.mode; L.cut = !!ev.restart;
      if (this.mode === 'anchor') {
        L.span = az(l.c) - az(f.c);
        L.field = (az(this.w1) - az(this.w0)) * this.dir;
        L.out = this.cols.filter(c => c.out).length;
      } else {
        L.span = (l.y + az(l.c)) - (f.y + az(f.c));
        L.field = az(l.c) - az(f.c);
        L.out = 0;
      }
      L.dur = this.t != null ? ev.t - this.t : null;
    }
    this.ages = []; this.cols = []; this.scanYaw = Motion.uyaw; this.mode = ev.mode; this.nCols = ev.cols;
    this.w0 = ev.w0; this.w1 = ev.w1; this.t = ev.t; this.T = ev.T; this.dir = ev.dir || 1; this.yaw0 = ev.yaw0; this.tau = ev.tau || null;
  },
  onCol(ev) {
    if (ev.age != null) this.ages.push(Math.max(0, ev.age));
    // ev.x: the fractional screen column a foveated step played (its picture column is ev.col).
    this.cols.push({ c: ev.x != null ? ev.x : ev.col, y: this.mode === 'live' ? Motion.uyaw : this.scanYaw, out: ev.out });
  }
});
// The unsplit sweep's track, with one track per split-ear stream and the manual figures.
export const Stats = Object.assign(newTrack(), {
  streams: [newTrack(), newTrack()],
  /* Manual mode: no sweeps, so lag is the picture age over the last second, and coverage
     is the heading range your turning swept over the last second (sampled each frame). */
  man: { ages: [], yaws: [], col: 32 },
  onManual(ev) {
    const now = performance.now(), m = this.man;
    m.ages.push([now, Math.max(0, ev.age)]); m.col = ev.col;
    while (m.ages.length && now - m.ages[0][0] > 1000) m.ages.shift();
    this.t = null;
  },
  sampleYaw(now) {
    const m = this.man; m.yaws.push([now, Motion.uyaw]);
    while (m.yaws.length && now - m.yaws[0][0] > 1000) m.yaws.shift();
  },
  manualFigures() {
    const m = this.man, ages = m.ages.map(x => x[1]), ys = m.yaws.map(x => x[1]);
    return {
      lag: ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null, max: ages.length ? Math.max(...ages) : null,
      swept: ys.length ? Math.max(...ys) - Math.min(...ys) : 0, col: m.col
    };
  },
});

/* Coverage of the last sweep, shared by the stats grid and the spoken description. */
export function spanParts(s) {
  if (s.span == null) return null;
  // Measure along the sweep, so a right-to-left sweep reads the same way as a left-to-right one.
  const rtl = s.field < 0, sp = rtl ? -s.span : s.span, f = Math.abs(s.field);
  const way = rtl ? 'right to left' : '';
  if (f < 0.5) return { sp: Math.abs(sp), f, single: true, way };
  const r = sp / f;
  let d, said;
  if (s.mode === 'anchor') {
    // Each column sits at its true world spacing; only how far the sweep got changes.
    if (s.cut) d = said = 'cut short by a restart';
    else if (Math.abs(r - 1) < 0.08) { d = 'matches the field'; said = 'matching the field'; }
    else if (r < 1) { d = `ended early, ×${r.toFixed(2)} of the field`; said = `ended early, ${r.toFixed(2)} of the field`; }
    else { d = `ran long, ×${r.toFixed(2)} of the field`; said = `ran long, ${r.toFixed(2)} times the field`; }
    return { sp, f, d, said, way, anchor: true, dur: s.dur, out: s.out };
  }
  if (Math.abs(r) < 0.15) d = said = 'locked on one direction';
  else if (r < 0) d = said = 'running backwards';
  else if (Math.abs(r - 1) < 0.08) { d = 'matches the field'; said = 'matching the field'; }
  else if (r > 1) { d = `squeezed ×${r.toFixed(2)}`; said = `squeezed ${r.toFixed(2)} times`; }
  else { d = `stretched ×${(1 / r).toFixed(2)}`; said = `stretched ${(1 / r).toFixed(2)} times`; }
  if (s.cut) { d += ' · cut short by a restart'; said += ', cut short by a restart'; }
  return { sp, f, d, said, way };
}
// The coverage of a track's last sweep, as shown in the stats grid.
export function spanText(s) {
  const q = spanParts(s);
  if (!q) return '–';
  const way = q.way ? ` · ${q.way}` : '';
  if (q.single) return `${noNegZero(q.sp.toFixed(0))}° (single column)${way}`;
  let t = `${noNegZero(q.sp.toFixed(0))}° of ${q.f.toFixed(0)}° · ${q.d}${way}`;
  if (q.anchor) {
    if (q.dur != null) t += ` · in ${q.dur >= 1 ? q.dur.toFixed(2) + ' s' : Math.round(q.dur * 1000) + ' ms'}`;
    if (q.out) t += ` · ${q.out} col${q.out === 1 ? '' : 's'} out of view, silent`;
  }
  return t;
}

const HIDDEN_IN_TRIAL = 'Hidden during the trial';
/* Per-stream figures of split-ear streams: each half's columns, the column time (doubled
   with "same sweep time"), the time one stream takes, and each stream's pitch-separation
   limit (the right half's is wider when it is pitched higher). shared: columns played by
   both halves (overlap), or, below zero, left out at the centre (gap). */
export function splitFigures(p) {
  const R = ScanSynth.splitRanges(p), tau = p.T / p.cols * (p.stime === 'same' ? 2 : 1);
  // Alternating: the halves take turns, so one cycle is both halves one after the other.
  const K = R.map(r => r.hi - r.lo + 1), alt = p.spat === 'alternate', sweep = alt ? (K[0] + K[1]) * tau : Math.max(K[0], K[1]) * tau;
  const up = p.stell === 'pitch' ? Math.pow(2, (p.ssemi || 0) / 12) : 1;
  const bounds = [1 + (p.fh - p.fl) * tau / 2, 1 + (p.fh - p.fl) * up * tau / 2];
  return { R, tau, K, sweep, bounds, shared: K[0] + K[1] - (p.w1 - p.w0 + 1), up, alt };
}
// A time in milliseconds with one decimal, from seconds.
export const msText = v => (v * 1000).toFixed(1);
// The foveated centre in the sweep figure, when on and when the sweep uses it.
function foveaTag(p) {
  if (!p.fovea || noSweep(p.mode) || (p.split && !ScanSynth.fovDense(p.spat))) return '';
  return ` · foveated ${Scanner.foveaName()}, centre ×${(1 / (1 - p.fovea)).toFixed(1)}`;
}
// A time in seconds as "1.50 s" or "250 ms".
const secText = v => v >= 1 ? v.toFixed(2) + ' s' : (v * 1000).toFixed(0) + ' ms';
// The split-ear figures in the stats grid, over the unsplit ones.
function renderSplitStats(p, hidden, manual, ol) {
  const f = splitFigures(p), b = f.bounds;
  if (manual) {
    $('stScan').textContent = `No sweep: two slices, your movement scans · ${msText(f.tau)} ms/col`;
    $('stWin').textContent = `2 slices, ${Math.round(p.mposL * 100)}% and ${Math.round(p.mposR * 100)}% across`;
    $('stRefresh').textContent = `Continuous, both re-read every ${msText(f.tau)} ms`;
  } else {
    $('stScan').textContent = (f.alt ? `${secText(f.sweep)} per cycle, halves taking turns · ${msText(f.tau)} ms/col` : `${secText(f.sweep)} per half, both at once · ${msText(f.tau)} ms/col`) + foveaTag(p);
    $('stWin').textContent = `L ${f.K[0]} + R ${f.K[1]} of ${p.cols} cols${f.shared > 0 ? ` · ${f.shared} shared` : f.shared < 0 ? ` · ${-f.shared} left out` : ''}`;
    $('stRefresh').textContent = `${(1 / f.sweep).toFixed(1)} ${f.alt ? 'cycles' : 'sweeps'}/s in each ear`;
  }
  const over = p.rows > Math.min(b[0], b[1]);
  $('stBound').textContent = (Math.floor(b[0]) === Math.floor(b[1]) ? `≈ ${Math.floor(b[0])} rows per half` : `≈ L ${Math.floor(b[0])} · R ${Math.floor(b[1])} rows`) +
    ` · using ${p.rows}${over ? ' · over the limit' : ''}`;
  $('stBoundBox').classList.toggle('warn', over);
  if (hidden || manual) return;
  const T = Stats.streams, lag = t => t.last.lag == null ? '–' : (t.last.lag * 1000 + ol).toFixed(0);
  $('stLag').textContent = Engine.running && (T[0].last.lag != null || T[1].last.lag != null) ? `L ${lag(T[0])} · R ${lag(T[1])} ms avg` : '–';
  $('stSpan').textContent = Engine.running ? `L: ${spanText(T[0].last)} | R: ${spanText(T[1].last)}` : '–';
}
// Fills the stats grid from the current parameters and the last sweep.
export function renderStats(p) {
  // Pitch-separation limit: Meijer's (1992) cross-talk criterion, tones a column time tau long
  // need about 2 / tau Hz between them, so about 1 + (fh - fl) tau / 2 rows (Gabor, 1946).
  const tau = p.T / p.cols, K = p.w1 - p.w0 + 1, sweep = tau * K, bound = 1 + (p.fh - p.fl) * tau / 2;
  // While the mode is hidden (a blind trial or a blind study block) the manual mode shows
  // the ordinary sweep figures from the settings, so the figures do not give it away.
  const hidden = modeHidden(), manual = p.mode === 'manual' && !hidden, chord = p.mode === 'chord' && !hidden;
  if (chord) {
    const C = Stats.chord, bands = C ? C.bands.reduce((a, b) => a + b, 0) : K;
    $('stScan').textContent = `No sweep: all ${bands === K ? K + ' columns' : bands + ' bands'} at once`;
    $('stWin').textContent = `${K} of ${p.cols} cols (${Math.round(K / p.cols * 100)}%)${p.split ? ', a half per ear' : ''}`;
    $('stRefresh').textContent = `Continuous, refreshed every ${ScanSynth.CHORD_MS} ms`;
  } else if (manual) {
    $('stScan').textContent = `No sweep: your movement scans · ${(tau * 1000).toFixed(1)} ms/col`;
    $('stWin').textContent = `1 column, ${Math.round(p.mpos * 100)}% across`;
    $('stRefresh').textContent = `Continuous, re-read every ${(tau * 1000).toFixed(1)} ms`;
  } else {
    $('stScan').textContent = `${sweep >= 1 ? sweep.toFixed(2) + ' s' : (sweep * 1000).toFixed(0) + ' ms'} · ${(tau * 1000).toFixed(1)} ms/col${foveaTag(p)}`;
    $('stWin').textContent = `${K} of ${p.cols} cols (${Math.round(K / p.cols * 100)}%)`;
    $('stRefresh').textContent = `${(1 / sweep).toFixed(1)} sweeps/s`;
  }
  const over = p.rows > bound && !chord;
  // The warning is spelled out in text as well as coloured, so it never relies on colour alone.
  $('stBound').textContent = chord ? `None from column time: steady tones · ${p.rows} rows` : `≈ ${Math.floor(bound)} rows · using ${p.rows}${over ? ' · over the limit' : ''}`;
  $('stBoundBox').classList.toggle('warn', over);
  const om = Math.round(Motion.omega) || 0; // '|| 0' turns -0 into 0, which used to show as "-0°/s"
  $('stTurn').textContent = Study.hidesHeading() ? 'Hidden during the study trial'
    : `${Math.round(Motion.yaw) % 360}° · ${om >= 0 ? '+' : ''}${om}°/s · ${TURN_WORDS[TurnState.state]}`;
  const ol = Engine.outLatency();
  // Lag and coverage differ sharply between the modes, so showing them during a
  // blind trial gives the answer away. They come back as soon as the guess is made.
  if (hidden) { $('stLag').textContent = HIDDEN_IN_TRIAL; $('stSpan').textContent = HIDDEN_IN_TRIAL; }
  else if (chord) {
    const m = Stats.manualFigures();
    $('stLag').textContent = Engine.running && m.lag != null ? `${(m.lag * 1000 + ol).toFixed(0)} ms avg · ${(m.max * 1000 + ol).toFixed(0)} max · picture age` : '–';
    $('stSpan').textContent = Engine.running ? `${((p.w1 - p.w0 + 1) / p.cols * FOV).toFixed(0)}° all the time, the whole field at once` : '–';
  } else if (manual) {
    const m = Stats.manualFigures();
    $('stLag').textContent = Engine.running && m.lag != null ? `${(m.lag * 1000 + ol).toFixed(0)} ms avg · ${(m.max * 1000 + ol).toFixed(0)} max · picture age` : '–';
    $('stSpan').textContent = Engine.running ? `${Math.round(m.swept)}° swept by your turning in the last second` : '–';
  } else {
    // In the world-anchored mode this is the picture's age; the directions themselves were
    // fixed when the sweep began, which the coverage figure's duration shows.
    $('stLag').textContent = Engine.running && Stats.last.lag != null
      ? `${(Stats.last.lag * 1000 + ol).toFixed(0)} ms avg · ${(Stats.last.max * 1000 + ol).toFixed(0)} max${Stats.last.mode === 'anchor' ? ' · picture age; aim set at sweep start' : ''}` : '–';
    $('stSpan').textContent = Engine.running ? spanText(Stats.last) : '–';
  }
  if (p.split && !splitHidden() && !chord) renderSplitStats(p, hidden, manual, ol);
  $('stEngine').textContent = Engine.ctx ? `${Engine.kind} · ${(Engine.ctx.sampleRate / 1000).toFixed(1)} kHz · out ${ol.toFixed(0)} ms` : 'Off';
  renderTurnReadout();
}
/* The Turning card's readout: the turning state in words and arrows (never colour alone)
   and the gyro's figures. Not a live region: changes are spoken by TurnState, rate-limited. */
function renderTurnReadout() {
  const st = TurnState.text();
  if ($('turnStateV').textContent !== st) $('turnStateV').textContent = st;
  const g = Motion.gyro, f = v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}°/s`;
  const t = !g.on ? 'off' : !g.got ? 'waiting for data' : `raw ${f(g.rate)} · bias ${f(g.bias)} · in use ${f(g.used)}`;
  if ($('gyroRead').textContent !== t) $('gyroRead').textContent = t;
  const pr = $('picRead'), pt = pictureText();
  if (pr && pr.textContent !== pt) pr.textContent = pt;
}
/* The picture estimate's readout: off, or the last new frame's shift as a percentage of the
   view, the apparent turn speed and how well the frames matched. Written in words and signs,
   refreshed with the stats (5 times a second), and not a live region. */
function pictureText() {
  const sm = selfMotion();
  if (sm === 'room') return 'not used in the virtual room';
  if (sm !== 'picture') return 'off';
  const L = PictureShift.last, sg = v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
  if (!PictureShift.prev) return 'waiting for frames';
  const rate = Motion.picture.rateOut;
  if (performance.now() - (L.at || 0) > 500) return `apparent turn ${sg(rate)}°/s · no new frames: the picture is still`;
  const slid = (v, pos, neg) => Math.abs(v) < 0.0005 ? '' : `${Math.abs(v * 100).toFixed(1)}% ${v > 0 ? pos : neg}`;
  const moved = [slid(L.fx, 'right', 'left'), Settings.on('estVertical') ? slid(L.fy, 'down', 'up') : ''].filter(Boolean).join(' and ') || 'nothing';
  return `apparent turn ${sg(rate)}°/s · picture last slid ${moved} · match ${Math.round(L.conf * 100)}%${!L.ok ? ' (too low, counted as still)' : ''}`;
}
