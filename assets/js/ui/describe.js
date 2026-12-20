/* Describe now: the spoken summary of the current figures, and the words it is built from
   (turn speed, what is in view, the source with its crop and self-motion estimate,
   split-ear streams, the further options and the anchored directions). */

import { Engine, GENTLE_CEIL, gentleOn, volUsed } from '../engine.js';
import { Heard } from '../heard.js';
import { MotionLayer, PictureShift } from '../imager.js';
import { anchorYaw, Motion, selfMotion, TURN_WORDS, TurnState } from '../motion.js';
import { Profiles, Settings } from '../profiles.js';
import { QuestionsUI } from '../questionnaire-ui.js';
import { Recs } from '../recordings.js';
import { MODE_NAMES, modeHidden, noSweep, Restart, Scanner, splitHidden, viewDegrees } from '../scanner.js';
import { Scene } from '../scene.js';
import { cropWords, Source, SOURCE_NAMES } from '../source.js';
import { msText, spanParts, splitFigures, Stats } from '../stats.js';
import { ScanSynth } from '../synth.js';
import { $, FOV, relAz, secondsWords } from '../util.js';
import { Study } from '../study/tasks.js';
import { Announce } from './announce.js';

// A turn speed in words: "still", or "plus 20 degrees per second rightward".
function speedWords(w) {
  const r = Math.round(w);
  if (Math.abs(r) < 2) return 'still';
  return `${r > 0 ? 'plus' : 'minus'} ${Math.abs(r)} degrees per second ${r > 0 ? 'rightward' : 'leftward'}`;
}
// ", facing the pole" (or another object) when one is within 12 degrees of straight ahead, else "".
export function facingWords(yaw) {
  let best = null;
  for (const o of Scene.objs) { const r = Math.abs(relAz(o.az, yaw)); if (r <= 12 && (!best || r < best.r)) best = { name: o.name, r }; }
  return best ? `, facing the ${best.name}` : '';
}
// The room's objects in view, left to right, in words.
export function inViewWords(yaw) {
  const seen = Scene.objs.map(o => ({ name: o.name, rel: relAz(o.az, yaw) }))
    .filter(o => Math.abs(o.rel) <= FOV / 2).sort((a, b) => a.rel - b.rel);
  if (!seen.length) return 'nothing in view';
  return 'in view: ' + seen.map(o => `the ${o.name} ${Math.abs(o.rel) < 8 ? 'ahead' : o.rel < 0 ? 'on the left' : 'on the right'}`).join(', ');
}
// The heading in whole degrees, 0 to 359.
export function headingDeg() { return Math.round(Motion.yaw) % 360; }

/* Spoken summary of the current figures, on request only (button or D key). */
export function describe() {
  const p = Scanner.p || Scanner.push();
  const tau = p.T / p.cols, K = p.w1 - p.w0 + 1, sweep = tau * K, bound = 1 + (p.fh - p.fl) * tau / 2;
  const parts = [];
  parts.push(`Sound ${Engine.running ? 'on' : 'off'}.`);
  const hidden = modeHidden(), manual = p.mode === 'manual' && !hidden;
  parts.push(Scanner.blind ? 'Mode hidden for a blind trial.' : Study.blind ? 'Mode hidden for this blind study block.' : `Mode: ${MODE_NAMES[Scanner.mode()]}.`);
  parts.push(Profiles.idx.list.length > 1 ? `Profile: ${Profiles.active().name}.` : '');
  parts.push(QuestionsUI.describeWords());
  parts.push(...Study.describeParts(), ...Recs.describeParts());
  parts.push(...sourceWords());
  const split = p.split && !splitHidden();
  parts.push(splitHidden() ? 'Split-ear streams hidden for this trial.' : split ? splitWords(p, manual) : 'Split-ear streams off.');
  parts.push(...newOptionWords(p, hidden));
  if (gentleOn()) parts.push(`Gentle sound on: volume ${Math.round(volUsed())} percent${Settings.num('vol') > GENTLE_CEIL ? `, held at ${GENTLE_CEIL}` : ''}, soft limiter, no click.`);
  if (Study.hidesHeading()) parts.push('Heading and what is in view are hidden during the study trial.');
  else parts.push(`Heading ${headingDeg()} degrees${Source.kind === 'scene' ? ', ' + inViewWords(Motion.yaw) : ''}.`);
  parts.push(`Turn speed ${speedWords(Motion.omega)}. Turning state: ${TURN_WORDS[TurnState.state]}.`);
  if (!hidden && p.mode === 'chord') {
    const C = Stats.chord, bands = C ? C.bands.reduce((a, b) => a + b, 0) : K;
    parts.push(`All at once: no sweep. ${bands === K ? `All ${K} columns of the field` : `The field in ${bands} bands`} sound together as one chord, each panned by its place across the picture, rows as pitch and brightness as loudness, refreshed from the newest picture every ${ScanSynth.CHORD_MS} milliseconds${C && C.lim < 0.99 ? `, held ${Math.round(-20 * Math.log10(C.lim))} decibels down so it is not harsh` : ''}.`);
  } else if (!hidden) parts.push(Scanner.mode() === 'anchor'
    ? `World-anchored sweep on: each column keeps the direction it had when the sweep began, and ${$('anchorEnd').value === 'fixed' ? 'every sweep keeps its usual length' : 'a sweep ends when it reaches the far edge'}.${Study.hidesHeading() ? '' : anchorWords()}`
    : manual && split ? 'Manual mode: no automatic sweep; your turning does the scanning.'
    : manual ? `Manual mode: no automatic sweep. One column, ${Math.round(p.mpos * 100)} percent across, plays all the time from the newest picture, and your turning does the scanning.`
    : 'World-anchored sweep off.');
  const sideWords = $('startSide').value === 'toward' ? 'from the edge you turn toward' : 'from the left edge';
  if (split) {
    parts.push(`Restart on turn ${Settings.on('restartTurn') ? `on, ${Restart.count} restart${Restart.count === 1 ? '' : 's'} so far` : 'off'}.`);
  } else if (p.mode === 'chord' && !hidden) {
    parts.push('');
  } else if (!manual) {
    parts.push(`Sweeps run ${Stats.dir < 0 ? 'right to left' : 'left to right'}. Restart on turn ${Settings.on('restartTurn') ? `on, ${sideWords}, ${Restart.count} restart${Restart.count === 1 ? '' : 's'} so far` : 'off'}.`);
    parts.push(`Sweep ${secondsWords(sweep)}, using ${K} of ${p.cols} columns, ${(1 / sweep).toFixed(1)} sweeps per second.`);
  } else parts.push(`The slice is re-read every ${(tau * 1000).toFixed(1)} milliseconds.`);
  if (hidden) parts.push('Lag and coverage are hidden during the trial.');
  else if (p.mode === 'chord') {
    const m = Stats.manualFigures(), ol = Engine.outLatency();
    if (Engine.running && m.lag != null) parts.push(`Lag ${Math.round(m.lag * 1000 + ol)} milliseconds on average, ${Math.round(m.max * 1000 + ol)} at most. The whole field, ${Math.round((p.w1 - p.w0 + 1) / p.cols * FOV)} degrees, is heard all the time.`);
    else parts.push('Lag and coverage are measured once the sound is on.');
  } else if (split && !manual) {
    const ol = Engine.outLatency();
    if (!Engine.running) parts.push('Lag and coverage are measured once the sound is on.');
    else ['Left half', 'Right half'].forEach((name, k) => {
      const t = Stats.streams[k], q = spanParts(t.last);
      if (t.last.lag == null) return;
      let w = `${name}: lag ${Math.round(t.last.lag * 1000 + ol)} milliseconds on average`;
      if (q && !q.single) w += `; last sweep covered ${Math.round(q.sp)} degrees across a ${Math.round(q.f)} degree span, ${q.said}${q.way ? ', ' + q.way : ''}`;
      if (q && q.anchor && q.dur != null) w += `, in ${secondsWords(q.dur)}`;
      if (q && q.anchor && q.out) w += `, with ${q.out} column${q.out === 1 ? '' : 's'} out of view and silent`;
      parts.push(w + '.');
    });
  } else if (manual) {
    const m = Stats.manualFigures(), ol = Engine.outLatency();
    if (Engine.running && m.lag != null) parts.push(`Lag ${Math.round(m.lag * 1000 + ol)} milliseconds on average, ${Math.round(m.max * 1000 + ol)} at most. Your turning swept ${Math.round(m.swept)} degrees in the last second.`);
    else parts.push('Lag and coverage are measured once the sound is on.');
  } else if (Engine.running && Stats.last.lag != null) {
    const ol = Engine.outLatency();
    parts.push(`Lag ${Math.round(Stats.last.lag * 1000 + ol)} milliseconds on average, ${Math.round(Stats.last.max * 1000 + ol)} at most.`);
    const q = spanParts(Stats.last);
    if (q) {
      let t = q.single ? `Last sweep covered ${Math.round(q.sp)} degrees in a single column`
        : `Last sweep covered ${Math.round(q.sp)} degrees of the world across a ${Math.round(q.f)} degree field, ${q.said}`;
      if (q.way) t += `, ${q.way}`;
      if (q.anchor && q.dur != null) t += `, in ${secondsWords(q.dur)}`;
      if (q.anchor && q.out) t += `, with ${q.out} column${q.out === 1 ? '' : 's'} out of view and silent`;
      parts.push(t + '.');
    }
  } else parts.push('Lag and coverage are measured once the sound is on.');
  const lim = p.mode === 'chord' ? Infinity : split ? Math.min(...splitFigures(p).bounds) : bound;
  if (p.rows > lim) parts.push(`Warning: ${p.rows} rows is more than the pitch-separation limit of about ${Math.floor(lim)}${split ? ' per stream' : ''}.`);
  const text = parts.filter(Boolean).join(' ');
  const out = $('describeOut'); out.textContent = text; out.hidden = false;
  Announce.say(text, 'describe', true);
}

/* The source in words, for Describe now: which one, what is shared, the crop, and where
   self-motion comes from (with the picture estimate's latest figures). */
export function sourceWords() {
  const t = [];
  if (Source.kind === 'screen') t.push(Source.stream ? `Source: screen or window, sharing ${Source.label ? Source.label : 'a screen'}; its own sound is not used.` : 'Source: screen or window, not shared yet: press Choose a screen or window.');
  else t.push(`Source: ${SOURCE_NAMES[Source.kind]}.`);
  if (Source.kind === 'scene') return t;
  t.push(cropWords());
  const sm = selfMotion();
  if (sm === 'gyro') t.push(`Self-motion from the gyro and turn controls${Motion.gyro.on ? '' : ', with the gyro off'}.`);
  else if (sm === 'none') t.push('Self-motion: none. The motion layer compares frames as they are.');
  else {
    const L = PictureShift.last, sd = Settings.num('screenDeg'), mask = Settings.num('hudMask');
    const rate = Math.round(Motion.picture.rateOut), say = Math.abs(rate) < 2 ? 'still' : `${Math.abs(rate)} degrees per second ${rate > 0 ? 'rightward' : 'leftward'}`;
    t.push(`Self-motion estimated from the picture, the view counted as ${sd} degrees wide${mask ? `, ignoring the top and bottom ${mask} percent` : ''}${Settings.on('estVertical') ? ', sideways and up and down' : ', sideways only'}. ` +
      (!PictureShift.prev ? 'No frames compared yet.' : `Apparent turn ${say}; ${L.ok ? `last match confidence ${Math.round(L.conf * 100)} percent` : `the last frame did not match well, ${Math.round(L.conf * 100)} percent, so it counted as no movement`}.`));
  }
  return t;
}

/* The motion layer, the foveated centre and edge emphasis in words, for Describe now. */
export const ML_STYLE_WORDS = { trem: 'a tremolo flutter', bright: 'a brighter timbre', noise: 'a noise texture' };
function newOptionWords(p, hidden) {
  const t = [];
  if (p.ml) {
    const sm = selfMotion(), src = sm === 'room' ? 'exact in the virtual room'
      : sm === 'picture' ? `by the picture's own measured shift, with the ${SOURCE_NAMES[Source.kind]}`
      : sm === 'none' ? `none, so every change is heard, with the ${SOURCE_NAMES[Source.kind]}`
      : `an estimate from your turning, with the ${SOURCE_NAMES[Source.kind]}`;
    t.push(`Motion layer on: what moved beyond your own turning plays as ${ML_STYLE_WORDS[p.ml.style] || p.ml.style}, at ${Settings.num('mlLevel')} percent, ignoring changes under ${Settings.num('mlThresh')} percent${p.ml.only ? ', with the main sound off: motion only' : ''}; compensation ${src}.` +
      (Engine.running && !Study.running ? ` Just now ${MotionLayer.words()}.` : '') + (Settings.on('mlSay') ? (Study.running ? ' Motion announcements are paused during the block.' : ' Moving things are announced.') : ''));
  } else t.push('Motion layer off.');
  if (p.fovea && !hidden && !noSweep(p.mode)) t.push(p.split && !ScanSynth.fovDense(p.spat) ? `Foveated centre set to ${Scanner.foveaName()}, but parallel split does not use it.`
    : `Foveated centre ${Scanner.foveaName()}: steps near the ${p.split ? 'centre seam' : 'view centre'} are ${(1 / (1 - p.fovea)).toFixed(1)} times denser and those at the far edge ${(1 / (1 + 2 * p.fovea)).toFixed(2)} times as dense, in the same sweep time.`);
  if (Scanner.edgesOn()) t.push(`Edge emphasis on, ${Settings.num('edgeAmt')} percent: outlines are louder.`);
  return t;
}

/* The split-ear state in words, for Describe now. */
export const PATTERN_WORDS = {
  outward: 'each sweeping from the centre out to its own edge', mirrored: 'mirrored, the same as outward: each sweeping from the centre out to its own edge',
  inward: 'each sweeping from its outer edge in to the centre', parallel: 'both sweeping left to right',
  alternate: 'taking turns: the left half sweeps from the centre out to the left edge, then the right half from the centre out to the right edge'
};
function splitWords(p, manual) {
  const f = splitFigures(p), ears = p.scross ? 'crossed: the left half plays in the right ear and the right half in the left ear'
    : 'the left half plays in the left ear and the right half in the right ear';
  const t = [`Split-ear streams on, ${ears}${p.spat === 'alternate' && !manual && p.mode !== 'chord' ? ', taking turns' : ', both at once'}.`];
  if (p.mode === 'chord') t.push('All at once with split: each half sounds as one chord in its own ear.');
  else if (manual) t.push(`Manual mode with split: two fixed slices, ${Math.round(p.mposL * 100)} and ${Math.round(p.mposR * 100)} percent across, each re-read every ${msText(f.tau)} milliseconds.`);
  else {
    let pat = PATTERN_WORDS[p.spat] || PATTERN_WORDS.outward;
    if (p.spat === 'parallel' && Stats.streams[0].dir < 0) pat = 'both sweeping right to left';
    t.push(`Pattern ${p.spat === 'alternate' ? 'alternating' : p.spat}: ${pat}.`);
    if (f.alt) t.push(`One cycle, both halves in turn, takes ${secondsWords(f.sweep)}, so each ear hears its half ${(1 / f.sweep).toFixed(1)} times a second, ${msText(f.tau)} milliseconds per column.`);
    else t.push(p.stime === 'same'
      ? `Each column lasts twice as long, ${msText(f.tau)} milliseconds, so each half takes ${secondsWords(f.sweep)}, as long as an unsplit sweep.`
      : `Each half covers ${f.K[0] === f.K[1] ? f.K[0] : f.K[0] + ' and ' + f.K[1]} columns in ${secondsWords(f.sweep)}, so the whole field is heard in half the usual time, ${(1 / f.sweep).toFixed(1)} times a second in each ear.`);
    if (f.shared > 0) t.push(`The halves share ${f.shared} column${f.shared === 1 ? '' : 's'} at the centre.`);
    else if (f.shared < 0) t.push(`${-f.shared} column${f.shared === -1 ? ' is' : 's are'} left out at the centre.`);
  }
  t.push(p.sstereo === 'hard' ? 'Hard split: each half is heard in one ear only.' : 'Stereo stays within each ear\'s side.');
  if (p.stell === 'pitch') t.push(`The right half is pitched ${p.ssemi} semitone${p.ssemi === 1 ? '' : 's'} higher.`);
  else if (p.stell === 'timbre') t.push('The right half has a brighter timbre.');
  return t.join(' ');
}

/* Where the anchored directions sit now, in words, for Describe now. */
function anchorWords() {
  if (Heard.split) return ['left', 'right'].map((n, k) => anchorTrackWords(Stats.streams[k], `The ${n} half's sweep`)).join('');
  return anchorTrackWords(Stats, "This sweep's");
}
function anchorTrackWords(T, who) {
  if (T.mode !== 'anchor' || T.yaw0 == null) return '';
  const moved = Math.round(anchorYaw() - T.yaw0);
  const F = viewDegrees(), half = (T.w1 - T.w0 + 1) / T.nCols * F / 2, mid = (T.w0 + T.w1 + 1) / 2 / T.nCols * F - F / 2 - moved;
  const side = v => Math.abs(v) < 1 ? 'straight ahead' : `${Math.abs(Math.round(v))} degrees ${v < 0 ? 'left' : 'right'}`;
  return ` ${who} directions now run from ${side(mid - half)} to ${side(mid + half)}${moved ? `, moved ${Math.abs(moved)} degrees ${moved > 0 ? 'left' : 'right'} on the view since it began, because you turned` : ''}.`;
}
