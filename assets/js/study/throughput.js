/* Effective throughput, with the measures of information theory (Shannon, 1948) credited in
   statistics.js: bits per trial and per second from the answers, with bootstrap
   intervals and minimum trial counts, beside the raw rates of the sound; its table,
   sentences and CSV. */

import { FILE_PREFIX, profileSlug } from '../profiles.js';
import { MODE_NAMES } from '../scanner.js';
import { Scene } from '../scene.js';
import { $, cap1, csvCell, noNegZero, saveFile } from '../util.js';
import { seededRng } from './design.js';
import { ERROR_TASKS, MOTION_NAMES, TASK_NAMES } from './names.js';
import { Progress, SERIES } from './progress.js';
import { bootstrap, Info, log2, sdtScores } from './statistics.js';
import { Announce } from '../ui/announce.js';

/* Per task, mode, motion and session (and all sessions together): how many bits a trial
   carried, from your answers, with a bootstrap 95% interval; bits per listening second and
   per second in all; and the raw rates of the signal beside them. A figure is refused, with
   the reason in words, below the trials it needs. */
export const TP_MIN = { identifyPer: 5, point: 10, change: 10, motion: 10 };
// The throughput figures, their table and sentences, and their CSV.
export const Throughput = {
  objs() { return Scene.objs.map(o => o.name); },
  // The figure for one group of trials (already without practice), or a refusal.
  compute(task, rows) {
    const out = { n: rows.length, status: 'ok', reason: '', bits: null, lo: null, hi: null, plugin: null, chance: 0, max: null, c: null, d: null };
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    if (task === 'identify') {
      const objs = this.objs(), ans = rows.filter(r => !r.timed_out && r.answer && objs.includes(r.answer) && objs.includes(r.target));
      const counts = objs.map(o => [o, ans.filter(r => r.target === o).length]).sort((a, b) => a[1] - b[1]);
      out.max = log2(objs.length); out.n = ans.length;
      if (counts[0][1] < TP_MIN.identifyPer) {
        out.status = 'refused';
        out.reason = `needs every object shown at least ${TP_MIN.identifyPer} times; the ${counts[0][0]} was shown ${counts[0][1]} time${counts[0][1] === 1 ? '' : 's'}. With fewer, most cells of the confusion table are noise and the estimate is biased upward`;
        return this.rates(out, rows);
      }
      const pairs = ans.map(r => [r.target, r.answer]), m = Info.mi(pairs, objs.length, objs.length);
      out.plugin = m.plugin; out.bias = m.bias; out.bits = Math.max(0, Math.min(out.max, m.mm));
      const b = bootstrap(pairs, s => { const x = Info.mi(s, objs.length, objs.length); return Math.max(0, Math.min(out.max, x.mm)); });
      if (b) { out.lo = b.lo; out.hi = b.hi; }
    } else if (ERROR_TASKS[task]) {
      const errs = rows.filter(r => r.signed_error_deg != null).map(r => r.signed_error_deg);
      out.n = errs.length; out.max = log2(360 / Info.EFF);
      if (errs.length < TP_MIN.point) {
        out.status = 'refused';
        out.reason = `needs at least ${TP_MIN.point} answered trials; there ${errs.length === 1 ? 'is' : 'are'} ${errs.length}. Below that the spread of the errors is too uncertain (about a quarter of itself or more)`;
        return this.rates(out, rows);
      }
      const p = Info.pointBits(errs); out.bits = p.bits; out.sd = p.sd; out.eff = p.eff;
      const b = bootstrap(errs, s => Info.pointBits(s).bits); if (b) { out.lo = b.lo; out.hi = b.hi; }
    } else if (task === 'change') {
      const S = rows.filter(r => r.sdt === 'hit' || r.sdt === 'miss'), N = rows.filter(r => r.sdt === 'fa' || r.sdt === 'cr');
      out.n = S.length + N.length; out.max = 1;
      if (S.length < TP_MIN.change || N.length < TP_MIN.change) {
        out.status = 'refused';
        out.reason = `needs at least ${TP_MIN.change} change trials and ${TP_MIN.change} catch trials; there are ${S.length} and ${N.length}. With fewer, the correction that keeps d′ finite pulls it far toward 0`;
        return this.rates(out, rows);
      }
      const s = sdtScores(rows); out.d = s.d; out.c = Info.criterion(s.H, s.F); out.bits = Info.dprimeBits(s.d);
      const b = this.bootPair(S, N, (s2, n2) => { const x = sdtScores(s2.concat(n2)); return x ? Info.dprimeBits(x.d) : null; });
      if (b) { out.lo = b.lo; out.hi = b.hi; }
    } else if (task === 'motion') {
      const v = rows.filter(r => r.correct != null && !r.timed_out);
      out.n = v.length; out.max = 1;
      if (v.length < TP_MIN.motion) {
        out.status = 'refused';
        out.reason = `needs at least ${TP_MIN.motion} answered trials; there ${v.length === 1 ? 'is' : 'are'} ${v.length}`;
        return this.rates(out, rows);
      }
      const f = s => Info.twoChoiceBits(Math.max(0.5, s.filter(r => r.correct).length / s.length));
      out.bits = f(v); const b = bootstrap(v, f); if (b) { out.lo = b.lo; out.hi = b.hi; }
    } else {
      out.status = 'refused';
      out.reason = 'not computed for the threshold task: the staircase keeps you near 71% right on purpose, so bits per trial would describe the procedure, not what you heard';
      return this.rates(out, rows);
    }
    // Per second: the mean bits per trial over the mean listening time, and over the mean whole trial.
    const timed = rows.filter(r => r.listen_ms != null && r.trial_ms != null);
    if (timed.length === rows.length && rows.length) {
      const L = mean(timed.map(r => r.listen_ms)) / 1000, T = mean(timed.map(r => r.trial_ms)) / 1000;
      out.perListen = L > 0 ? out.bits / L : null; out.perTotal = T > 0 ? out.bits / T : null; out.listenS = L; out.totalS = T;
    } else out.timeNote = 'needs the listening and trial times, which the log has from this version of the lab on';
    return this.rates(out, rows);
  },
  // Change and catch trials resampled separately, so each resample keeps both kinds.
  bootPair(S, N, stat, B = 1000) {
    const rnd = seededRng(20241219), vals = [];
    const draw = a => { const s = new Array(a.length); for (let i = 0; i < a.length; i++) s[i] = a[Math.floor(rnd() * a.length)]; return s; };
    for (let b = 0; b < B; b++) { const v = stat(draw(S), draw(N)); if (v != null && Number.isFinite(v)) vals.push(v); }
    if (vals.length < B / 2) return null;
    vals.sort((a, b) => a - b);
    return { lo: vals[Math.round(0.025 * (vals.length - 1))], hi: vals[Math.round(0.975 * (vals.length - 1))] };
  },
  // The raw rates: the mean over the trials that logged them.
  rates(out, rows) {
    const px = rows.filter(r => r.raw_px_s != null).map(r => r.raw_px_s), lim = rows.filter(r => r.pitch_limit_rows != null).map(r => r.pitch_limit_rows);
    out.rawPx = px.length ? px.reduce((a, b) => a + b, 0) / px.length : null;
    out.pitchLimit = lim.length ? lim.reduce((a, b) => a + b, 0) / lim.length : null;
    return out;
  },
  // Every group of one task: mode × motion × session, then all sessions together.
  groups(task, log) {
    const by = new Map();
    for (const r of log) {
      if (r.task !== task || r.practice) continue;
      const k = `${r.mode}|${r.motion}`; if (!by.has(k)) by.set(k, []); by.get(k).push(r);
    }
    const out = [];
    for (const S of SERIES) for (const m of Object.keys(MOTION_NAMES)) {
      const rows = by.get(`${S.mode}|${m}`); if (!rows) continue;
      const sess = [...new Set(rows.map(r => r.session))].sort((a, b) => a - b);
      for (const s of sess) out.push({ mode: S.mode, motion: m, session: s, rows: rows.filter(r => r.session === s) });
      if (sess.length > 1) out.push({ mode: S.mode, motion: m, session: null, rows });
    }
    return out.map(g => ({ ...g, tp: this.compute(task, g.rows) }));
  },
  bitsWords(t) {
    if (t.status !== 'ok') return `not shown: ${t.reason}`;
    const iv = t.lo != null ? ` (95% interval ${t.lo.toFixed(2)} to ${t.hi.toFixed(2)})` : '';
    return `${t.bits.toFixed(2)} bits per trial${iv}`;
  },
  refWords(task, t) {
    if (task === 'identify') return `0 bits is no information; at most ${t.max.toFixed(2)} bits with ${this.objs().length} objects${t.bias != null ? `; guessing alone would read about ${t.bias.toFixed(2)} bits before the correction` : ''}`;
    if (ERROR_TASKS[task]) return `0 bits for pointing at random; at most ${t.max.toFixed(2)} bits at the 1° resolution`;
    if (task === 'change' || task === 'motion') return '0 bits at chance; at most 1 bit per decision';
    return '–';
  },
  sentence(task, g) {
    const t = g.tp, head = `${cap1(TASK_NAMES[task])}, ${MODE_NAMES[g.mode]}, ${MOTION_NAMES[g.motion]}, ${g.session == null ? 'all sessions' : 'session ' + g.session}: `;
    if (t.status !== 'ok') return head + `throughput not shown: it ${t.reason}.`;
    let s = head + this.bitsWords(t);
    if (t.perListen != null) s += `, ${t.perListen.toFixed(2)} bits per listening second, ${t.perTotal.toFixed(2)} bits per second in all`;
    if (t.c != null) s += `; criterion ${noNegZero(t.c.toFixed(2))}`;
    if (t.rawPx != null) s += `. The sound carried about ${Math.round(t.rawPx)} picture points per second`;
    return s + '.';
  },
  render(task, log) {
    const gs = this.groups(task, log), head = $('tpHead'), tb = $('tpRows');
    $('tpCap').textContent = `Effective throughput for ${TASK_NAMES[task]}: per mode, motion and session, and all sessions together. Raw rates of the sound beside it.`;
    head.innerHTML = '<tr><th scope="col">Mode</th><th scope="col">Motion</th><th scope="col">Session</th><th scope="col">Trials</th><th scope="col">Bits per trial (95% interval)</th><th scope="col">Reference</th><th scope="col">Bits per listening second</th><th scope="col">Bits per second in all</th><th scope="col">Raw picture points per second</th><th scope="col">Pitch-separation limit (rows)</th></tr>';
    tb.textContent = '';
    for (const g of gs) {
      const t = g.tp, tr = document.createElement('tr');
      const cells = [cap1(MODE_NAMES[g.mode]), cap1(MOTION_NAMES[g.motion]), g.session == null ? 'All sessions' : String(g.session), String(g.rows.length),
        t.status === 'ok' ? `${t.bits.toFixed(2)}${t.lo != null ? ` (${t.lo.toFixed(2)} to ${t.hi.toFixed(2)})` : ''}` : `Not shown: ${t.reason}.`,
        this.refWords(task, t),
        t.perListen != null ? t.perListen.toFixed(2) : t.status === 'ok' && t.timeNote ? `Not shown: ${t.timeNote}.` : '–',
        t.perTotal != null ? t.perTotal.toFixed(2) : '–',
        t.rawPx != null ? String(Math.round(t.rawPx)) : '–', t.pitchLimit != null ? `about ${Math.floor(t.pitchLimit)}` : '–'];
      for (const c of cells) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
      tb.append(tr);
    }
    if (!gs.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 10; td.textContent = `No scored ${TASK_NAMES[task]} trials yet.`; tr.append(td); tb.append(tr); }
    const ul = $('tpSummary'); ul.textContent = '';
    const lines = this.lines(task, gs);
    for (const t of lines.length ? lines : [`No scored ${TASK_NAMES[task]} trials yet.`]) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
  },
  // Summary sentences: all sessions together where there are several, else the one session.
  lines(task, gs) { return gs.filter(g => g.session == null || !gs.some(h => h.session == null && h.mode === g.mode && h.motion === g.motion)).map(g => this.sentence(task, g)); },
  COLS: ['task', 'mode', 'motion', 'session', 'trials', 'status', 'reason', 'bits_per_trial', 'ci_low', 'ci_high', 'plugin_bits', 'max_bits',
    'bits_per_listen_s', 'bits_per_total_s', 'mean_listen_s', 'mean_trial_s', 'raw_px_per_s', 'pitch_limit_rows', 'd_prime', 'criterion_c', 'circular_sd_deg'],
  csv(log) {
    const r6 = v => v == null || !Number.isFinite(v) ? '' : Math.round(v * 1e6) / 1e6, lines = [this.COLS.join(',')];
    for (const task of Object.keys(TASK_NAMES)) for (const g of this.groups(task, log)) {
      const t = g.tp;
      lines.push([task, g.mode, g.motion, g.session == null ? 'all' : g.session, g.rows.length, t.status, t.reason, r6(t.bits), r6(t.lo), r6(t.hi), r6(t.plugin), r6(t.max),
        r6(t.perListen), r6(t.perTotal), r6(t.listenS), r6(t.totalS), r6(t.rawPx), r6(t.pitchLimit), r6(t.d), r6(t.c), r6(t.sd)].map(csvCell).join(','));
    }
    return lines.join('\r\n') + '\r\n';
  },
  download() {
    saveFile(`${FILE_PREFIX}-throughput-${profileSlug()}.csv`, this.csv(Progress.log()), 'text/csv');
    Announce.say('Downloading the effective throughput as a CSV file.', 'progress', true);
  }
};
