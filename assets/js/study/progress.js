/* Study progress: the score per task, mode, motion and session, as a chart, a table and
   sentences, with intervals, chance levels, learning curves, the answers-about-you filter
   and the journal ratings beside the scores. */

import { Answers } from '../answers.js';
import { Journal } from '../journal.js';
import { Profiles } from '../profiles.js';
import { Q_CHOICE, Questions } from '../questionnaire.js';
import { MODE_NAMES } from '../scanner.js';
import { $, cap1, noNegZero } from '../util.js';
import { StudyLog } from './log.js';
import { ERROR_TASKS, MOTION_NAMES, TASK_NAMES } from './names.js';
import { Stair } from './staircase.js';
import { bootstrap, fitExp, Info, sdtScores, zOf } from './statistics.js';
import { Study } from './tasks.js';
import { Throughput } from './throughput.js';
import { Announce } from '../ui/announce.js';

/* Per task, motion and mode: the mean angle error (Locate, Imagery) or the percent correct
   (Identify, Motion direction) in each session, as a line chart with a table and sentences.
   Timed-out trials are left out of means and counted as wrong in percentages. */
export const SERIES = [
  { mode: 'frame', shape: 'circle', dash: '' }, { mode: 'live', shape: 'square', dash: '7 4' },
  { mode: 'anchor', shape: 'triangle', dash: '2 4' }, { mode: 'manual', shape: 'diamond', dash: '10 4 2 4' }, { mode: 'chord', shape: 'down', dash: '1 3' }];
const PROG_FACTOR_WORDS = { 'ml-on': ', motion layer on', 'ml-off': ', motion layer off', 'fov-on': ', foveated', 'fov-off': ', uniform columns', 'edge-on': ', edge emphasis on', 'edge-off': ', edge emphasis off' };
/* The threshold task's score for some trials: the staircase estimate, from the reversals of
   each block's own staircase (replayed from the log in order), pooled as a geometric mean;
   null with fewer than 4 usable reversals (6 in a single block). */
export function stairScore(rows) {
  const blocks = new Map();
  for (const r of rows) { if (r.level_deg == null || r.correct == null || r.timed_out) continue; const k = r.session + '|' + r.block; if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(r); }
  let rev = [];
  // As Stair.estimate, block by block: the reversals after the first two, an even number, the last 8 at most.
  for (const b of blocks.values()) {
    const r = Stair.replay(b.sort((x, y) => x.trial - y.trial).map(x => [x.level_deg, !!x.correct])).reversals.slice(2), k = Math.min(8, r.length - (r.length % 2));
    if (k) rev = rev.concat(r.slice(-k));
  }
  if (rev.length < 4) return null;
  return Math.exp(rev.reduce((a, v) => a + Math.log(v), 0) / rev.length);
}
// The chance level of each task's score, in its own units, and words for it.
const CHANCE = { locate: 90, imagery: 90, identify: 100 / 7, motion: 50, change: 0 };
const lowerBetter = task => !!ERROR_TASKS[task] || task === 'threshold';
// The progress view: scores, intervals, sentences, the chart and the tables.
export const Progress = {
  metric(task, rows) {
    if (task === 'change') { const s = sdtScores(rows); return s ? s.d : null; }
    if (task === 'threshold') return stairScore(rows);
    if (ERROR_TASKS[task]) { const v = rows.filter(r => r.error_deg != null).map(r => r.error_deg); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
    const v = rows.filter(r => r.correct != null); return v.length ? 100 * v.filter(r => r.correct).length / v.length : null;
  },
  fmt(task, v) { return v == null ? '–' : task === 'change' ? `d′ ${noNegZero(v.toFixed(2))}` : task === 'threshold' ? `${v.toFixed(1)}°` : ERROR_TASKS[task] ? `${Math.round(v)}°` : `${Math.round(v)}%`; },
  // Words for the metric: what it is called and which way is better.
  metricName(task) { return task === 'change' ? 'd′ (sensitivity)' : task === 'threshold' ? 'threshold' : ERROR_TASKS[task] ? 'error' : 'accuracy'; },
  /* A bootstrap 95% interval for one group's score, or null with fewer than 5 trials (the
     interval would mostly show which few trials were drawn). Change and catch trials are
     resampled separately; the threshold has no interval here (its fit is in the notes). */
  ci(task, rows) {
    if (task === 'threshold') return null;
    if (task === 'change') {
      const S = rows.filter(r => r.sdt === 'hit' || r.sdt === 'miss'), N = rows.filter(r => r.sdt === 'fa' || r.sdt === 'cr');
      if (S.length < 5 || N.length < 5) return null;
      return Throughput.bootPair(S, N, (a, b) => { const s = sdtScores(a.concat(b)); return s ? s.d : null; });
    }
    const use = ERROR_TASKS[task] ? rows.filter(r => r.error_deg != null) : rows.filter(r => r.correct != null);
    return use.length < 5 ? null : bootstrap(use, s => this.metric(task, s));
  },
  ciWords(task, ci, n) { return ci ? `${this.fmt(task, ci.lo)} to ${this.fmt(task, ci.hi)}` : n < 5 || task !== 'threshold' ? 'too few trials (under 5 of each kind)' : 'see the fit in the notes'; },
  // Near the top or the bottom of the scale, where a change is hard to see; in words, or ''.
  edgeNote(task, rows, v) {
    if (v == null) return '';
    if (task === 'identify' || task === 'motion') return v >= 95 ? 'near ceiling: little room to improve' : v <= CHANCE[task] + 5 ? 'near chance' : '';
    if (ERROR_TASKS[task]) return v <= 3 ? 'near ceiling: close to the answer resolution' : v >= 80 ? 'near chance (pointing at random averages 90°)' : '';
    if (task === 'change') {
      const s = sdtScores(rows); if (!s) return '';
      const top = zOf((s.nS + 0.5) / (s.nS + 1)) - zOf(0.5 / (s.nN + 1));
      return s.hits === s.nS && s.fas === 0 ? `at the ceiling these trial counts allow (d′ ${top.toFixed(2)})` : Math.abs(s.d) < 0.3 ? 'near chance' : '';
    }
    if (task === 'threshold') {
      const f = Stair.fit(rows.filter(r => r.level_deg != null && r.correct != null && !r.timed_out).map(r => [r.level_deg, !!r.correct]));
      return f && rows.length >= 30 ? `fitted 75% point ${f.x75.toFixed(1)}°, slope ${f.beta.toFixed(1)}, over ${f.n} trials` : 'fit needs 30 trials';
    }
    return '';
  },
  // { 'mode|motion': [{ session, n, value, rt }] } for one task, sessions in order.
  series(task, log) {
    const groups = {};
    for (const r of log) {
      if (r.task !== task) continue;
      const k = `${r.mode}|${r.motion}`; (groups[k] = groups[k] || {});
      (groups[k][r.session] = groups[k][r.session] || []).push(r);
    }
    const out = {};
    for (const k in groups) out[k] = Object.keys(groups[k]).map(Number).sort((a, b) => a - b).map(s => {
      const rows = groups[k][s], rts = rows.filter(r => r.rt_ms != null).map(r => r.rt_ms);
      return { session: s, n: rows.length, value: this.metric(task, rows), rt: rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : null,
        sdt: task === 'change' ? sdtScores(rows) : null, fallback: rows.filter(r => r.fallback).length };
    }).filter(p => p.value != null);
    return out;
  },
  sentence(task, mode, motion, pts) {
    const head = `${cap1(TASK_NAMES[task])}, ${MODE_NAMES[mode]}, ${MOTION_NAMES[motion]}: `, err = lowerBetter(task);
    const what = this.metricName(task), f = v => this.fmt(task, v);
    if (pts.length === 1) return head + `${ERROR_TASKS[task] ? 'mean error' : what} ${f(pts[0].value)} in session ${pts[0].session} (${pts[0].n} trial${pts[0].n === 1 ? '' : 's'}).`;
    const a = pts[0].value, b = pts[pts.length - 1].value, d = b - a, flat = Math.abs(d) < (task === 'change' ? 0.2 : task === 'threshold' ? 0.3 : err ? 2 : 5);
    const verb = flat ? 'stayed about the same,' : d < 0 ? 'fell' : 'rose';
    return head + `${what} ${verb} from ${f(a)} to ${f(b)} over ${pts.length} sessions.`;
  },
  blockWords(task, rows) {
    const v = this.metric(task, rows), out = rows.filter(r => r.timed_out).length;
    if (task === 'change') {
      const s = sdtScores(rows), ch = rows.filter(r => r.sdt === 'hit' || r.sdt === 'miss'), ca = rows.filter(r => r.sdt === 'fa' || r.sdt === 'cr');
      const parts = `${ch.filter(r => r.sdt === 'hit').length} of ${ch.length} changes heard, ${ca.filter(r => r.sdt === 'fa').length} false alarm${ca.filter(r => r.sdt === 'fa').length === 1 ? '' : 's'} in ${ca.length} catch trial${ca.length === 1 ? '' : 's'}`;
      return (s ? `d′ ${noNegZero(s.d.toFixed(2))}: ${parts}` : `${cap1(parts)}; d′ needs both change and catch trials`) + (out ? `, ${out} timed out.` : '.');
    }
    if (task === 'threshold') {
      const r = rows.filter(x => x.level_deg != null), last = r[r.length - 1];
      return `${rows.length} trial${rows.length === 1 ? '' : 's'}, ${last ? last.stair_reversals : 0} reversals; ${v == null ? 'a threshold needs at least 6 reversals' : `staircase threshold ${v.toFixed(1)} degrees`}` + (out ? `, ${out} timed out.` : '.');
    }
    const t = ERROR_TASKS[task] ? `Mean error ${Math.round(v == null ? 0 : v)} degrees over ${rows.length} trial${rows.length === 1 ? '' : 's'}`
      : `${rows.filter(r => r.correct).length} of ${rows.length} correct`;
    return t + (out ? `, ${out} timed out.` : '.');
  },
  summaries(task, log) {
    const s = this.series(task, log), lines = [];
    for (const m of Object.keys(MOTION_NAMES)) for (const S of SERIES) { const pts = s[`${S.mode}|${m}`]; if (pts && pts.length) lines.push(this.sentence(task, S.mode, m, pts)); }
    return lines;
  },
  /* The study log, limited by "Split-ear streams" in the progress view (rows without it were
     unsplit), and by one answer about you as it was on each trial's date, when one is chosen. */
  log() {
    const f = $('progSplit').value, all = StudyLog.load().filter(r => !r.practice), pf = $('progFactor').value;
    let out = f === 'all' ? all : all.filter(r => !!r.split === (f === 'on'));
    // Rows logged before a factor existed count as off.
    if (pf !== 'all') {
      const [k, v] = pf.split('-'), on = v === 'on';
      out = out.filter(r => (k === 'ml' ? !!r.motion_layer : k === 'edge' ? !!r.edges : !!r.fovea && r.fovea !== 'uniform') === on);
    }
    const id = $('progTrait').value, v = $('progTraitVal').value;
    if (id && v !== 'group') { const hist = Answers.load(); out = out.filter(r => Answers.matches(Answers.at(r.time, hist).get(id), v)); }
    return out;
  },
  /* The question menu: every question about you whose answers come from a list (single or
     multiple choice, yes or no, a scale) in the questionnaire in use, then any such question
     answered earlier that is no longer asked. Keeps the profile's choice when it is there. */
  syncTraitOptions() {
    const sel = $('progTrait'), want = Object.prototype.hasOwnProperty.call(Profiles.cur, 'progTrait') ? String(Profiles.cur.progTrait) : sel.value;
    sel.textContent = '';
    const add = (v, text) => { const o = document.createElement('option'); o.value = v; o.textContent = text; sel.append(o); };
    add('', 'No question: all trials');
    const c = Questions.active(), cur = c ? c.of('profile').filter(q => Q_CHOICE[q.type]).map(q => q.id) : [];
    for (const id of cur) add(id, cap1(Questions.name(id)));
    for (const id of Answers.answeredIds()) {
      const f = Questions.find(id);
      if (!cur.includes(id) && f && f.q.target === 'profile' && Q_CHOICE[f.q.type]) add(id, `${cap1(Questions.name(id))} (not in the current questions)`);
    }
    sel.value = [...sel.options].some(o => o.value === want) ? want : '';
    this.syncTraitMenu();
  },
  // The answer menu follows the chosen question; it keeps its choice when that answer still exists.
  syncTraitMenu() {
    const id = $('progTrait').value, f = id ? Questions.find(id) : null, sel = $('progTraitVal'), keep = sel.value;
    sel.textContent = '';
    const add = (v, text) => { const o = document.createElement('option'); o.value = v; o.textContent = text; sel.append(o); };
    add('group', 'Every answer, grouped in the summary');
    if (f) { for (const o of Questions.options(f.q)) add(String(o.value), `Only: ${o.label}`); add('pns', 'Only: Prefer not to say'); add('unanswered', 'Only: not answered'); }
    sel.disabled = !f;
    sel.value = [...sel.options].some(o => o.value === keep) ? keep : 'group';
  },
  // Summary lines that group the chosen task's trials by the chosen question, as answered on each trial's date.
  traitLines(task, log) {
    const id = $('progTrait').value;
    if (!id || $('progTraitVal').value !== 'group') return [];
    const hist = Answers.load(), groups = new Map();
    for (const r of log) {
      if (r.task !== task) continue;
      const w = Questions.words(id, Answers.at(r.time, hist).get(id));
      if (!groups.has(w)) groups.set(w, []); groups.get(w).push(r);
    }
    if (!groups.size) return [];
    const parts = [...groups].map(([w, rows]) => `${w}: ${this.fmt(task, this.metric(task, rows))} over ${rows.length} trial${rows.length === 1 ? '' : 's'}`);
    return [`${cap1(TASK_NAMES[task])} by ${Questions.name(id)}, as it was on each trial's date, every mode and motion: ${parts.join('; ')}.`];
  },
  render() {
    const log = this.log(), task = $('progTask').value, motion = $('progMotion').value, err = ERROR_TASKS[task];
    const sessions = new Set(log.map(r => r.session)).size;
    $('progCount').textContent = log.length ? `(${log.length})` : '';
    $('studyCount').textContent = Study.running ? '(block running)' : '';
    const which = { all: '', off: ' with split off', on: ' with split on' }[$('progSplit').value] + (PROG_FACTOR_WORDS[$('progFactor').value] || '');
    $('progOverall').textContent = log.length ? `${log.length} study trial${log.length === 1 ? '' : 's'}${which} over ${sessions} session${sessions === 1 ? '' : 's'} in the profile ${Profiles.active().name}.` : `No study trials${which} yet.`;
    const lines = this.summaries(task, log).concat(this.traitLines(task, log)), ul = $('progSummary'); ul.textContent = '';
    const fb = log.filter(r => r.task === task && r.fallback).length;
    if (fb) lines.push(`${fb} ${TASK_NAMES[task]} trial${fb === 1 ? '' : 's'} used the single-stream fallback; they are scored like the others.`);
    for (const t of lines.length ? lines : [`No ${TASK_NAMES[task]} trials yet.`]) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
    this.chart(task, motion, log);
    // Table: every mode and motion for the task, one row per session.
    $('progTableCap').textContent = `${cap1(TASK_NAMES[task])}: per session, every mode and motion. ${task === 'change' ? 'd′, higher is better, with the hit and false-alarm rates and the criterion c' : task === 'threshold' ? 'Staircase threshold in degrees, lower is better' : err ? 'Mean angle error, lower is better' : 'Percent correct, higher is better'}. Each score has a bootstrap 95% interval: the range the score would likely fall in if the same sessions were run again. Practice trials are left out.`;
    $('progHead').innerHTML = `<tr><th scope="col">Mode</th><th scope="col">Motion</th><th scope="col">Session</th><th scope="col">Trials</th><th scope="col">${task === 'change' ? 'd′ (hits, false alarms)' : task === 'threshold' ? 'Threshold' : err ? 'Mean error' : 'Correct'}</th><th scope="col">95% interval</th><th scope="col">Chance level</th>${task === 'change' ? '<th scope="col">Criterion c</th>' : ''}<th scope="col">Mean response time</th><th scope="col">Notes</th></tr>`;
    const tb = $('progRows'); tb.textContent = '';
    const s = this.series(task, log), chance = task === 'change' ? 'd′ 0' : task === 'threshold' ? '–' : this.fmt(task, CHANCE[task]);
    for (const S of SERIES) for (const m of Object.keys(MOTION_NAMES)) for (const p of s[`${S.mode}|${m}`] || []) {
      const tr = document.createElement('tr'), rows = log.filter(r => r.task === task && r.mode === S.mode && r.motion === m && r.session === p.session);
      const score = p.sdt ? `${this.fmt(task, p.value)} (${Math.round(p.sdt.hitRate * 100)}%, ${Math.round(p.sdt.faRate * 100)}%)` : this.fmt(task, p.value);
      const cells = [cap1(MODE_NAMES[S.mode]), cap1(MOTION_NAMES[m]), String(p.session), String(p.n), score, this.ciWords(task, this.ci(task, rows), p.n), chance];
      if (task === 'change') { const c = Info.criterion(p.sdt.H, p.sdt.F); cells.push(`${noNegZero(c.toFixed(2))}${Math.abs(c) < 0.1 ? ', unbiased' : c > 0 ? ', leaning to "nothing changed"' : ', leaning to "changed"'}`); }
      cells.push(p.rt == null ? '–' : `${(p.rt / 1000).toFixed(1)} s`, this.edgeNote(task, rows, p.value) || '–');
      for (const t of cells) { const td = document.createElement('td'); td.textContent = t; tr.append(td); }
      tb.append(tr);
    }
    if (!tb.children.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = task === 'change' ? 10 : 9; td.textContent = 'No trials yet.'; tr.append(td); tb.append(tr); }
    this.curves(task, log);
    Throughput.render(task, log);
    this.ratings(task, log);
  },
  /* Learning curves: for each mode and motion with at least 4 sessions of 5 or more scored
     trials, the exponential fit across sessions; otherwise one sentence saying what is needed. */
  CURVE_SESSIONS: 4, CURVE_TRIALS: 5,
  curveLines(task, log) {
    const s = this.series(task, log), lines = []; let most = 0;
    for (const m of Object.keys(MOTION_NAMES)) for (const S of SERIES) {
      const pts = (s[`${S.mode}|${m}`] || []).filter(p => p.n >= this.CURVE_TRIALS);
      most = Math.max(most, pts.length);
      if (pts.length < this.CURVE_SESSIONS) continue;
      const f = fitExp(pts.map(p => [p.session, p.value])); if (!f) continue;
      const fm = v => this.fmt(task, v);
      lines.push(`${cap1(TASK_NAMES[task])}, ${MODE_NAMES[S.mode]}, ${MOTION_NAMES[m]}: fitted curve starts at ${fm(f.start)} and approaches ${fm(f.asym)}, closing about two thirds of the gap every ${f.tau.toFixed(1)} session${f.tau.toFixed(1) === '1.0' ? '' : 's'} (time constant); it accounts for ${Math.round(Math.max(0, f.r2) * 100)}% of the session-to-session variation (R² ${Math.max(0, f.r2).toFixed(2)}), over ${f.n} sessions. With one person and few sessions this describes your sessions; it is not a forecast.`);
    }
    if (!lines.length) lines.push(`No learning curve yet: a curve is fitted for a mode and motion once it has ${this.CURVE_SESSIONS} sessions with at least ${this.CURVE_TRIALS} scored trials each, because with fewer points a curve with three numbers fits almost anything. The most so far is ${most}.`);
    return lines;
  },
  curves(task, log) {
    const ul = $('progCurves'); ul.textContent = '';
    for (const t of this.curveLines(task, log)) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
  },
  /* Journal ratings beside the scores: one row per study session that has trials or notes, and
     one column per journal scale question (the ones in use, then any other answered in these
     notes). Notes count for a session when they were written during it (their studySession),
     and they follow the same split and question limits as the trials. */
  ratings(task, log) {
    const f = $('progSplit').value, id = $('progTrait').value, v = $('progTraitVal').value, hist = Answers.load();
    const notes = Journal.load().filter(n => n.studySession != null && (f === 'all' || !!n.split === (f === 'on')) &&
      (!id || v === 'group' || Answers.matches(Answers.at(n.time, hist).get(id), v)));
    const scales = Questions.ids('journal', [...new Set(notes.flatMap(n => Object.keys(n.answers || {})))])
      .map(qid => ({ key: qid, f: Questions.find(qid) })).filter(R => R.f && R.f.q.type === 'scale')
      .map(R => ({ key: R.key, label: cap1(Questions.name(R.key)), current: R.f.current }));
    const head = $('progRateHead'); head.textContent = '';
    const hr = document.createElement('tr');
    for (const text of ['Session', 'Date', 'Score', 'Notes'].concat(scales.map(R => R.label + (R.current ? '' : ' (not in the current questions)')))) {
      const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; hr.append(th);
    }
    head.append(hr);
    const sessions = [...new Set(log.filter(r => r.task === task).map(r => r.session).concat(notes.map(n => n.studySession)))].sort((a, b) => a - b);
    const tb = $('progRateRows'); tb.textContent = '';
    const rated = (n, k) => { const a = n.answers && n.answers[k]; return a && !a.pns ? a.value : null; };
    const mean = (arr, k) => { const x = arr.map(n => rated(n, k)).filter(Number.isFinite); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
    const trend = Object.create(null);
    for (const s of sessions) {
      const rows = log.filter(r => r.task === task && r.session === s), ns = notes.filter(n => n.studySession === s);
      const first = rows[0] || ns[0], date = first ? new Date(first.time).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '–';
      const m = Object.create(null); for (const R of scales) m[R.key] = mean(ns, R.key);
      for (const R of scales) if (m[R.key] != null) (trend[R.key] = trend[R.key] || []).push([s, m[R.key]]);
      const tr = document.createElement('tr');
      for (const text of [String(s), date, rows.length ? this.fmt(task, this.metric(task, rows)) : '–', String(ns.length), ...scales.map(R => m[R.key] == null ? '–' : m[R.key].toFixed(1))]) {
        const td = document.createElement('td'); td.textContent = text; tr.append(td);
      }
      tb.append(tr);
    }
    if (!tb.children.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 4 + scales.length; td.textContent = 'No study sessions yet.'; tr.append(td); tb.append(tr); }
    const which = { all: '', off: ', split off', on: ', split on' }[f];
    const said = scales.filter(R => (trend[R.key] || []).length > 1).map(R => {
      const p = trend[R.key], a = p[0][1], b = p[p.length - 1][1], d = b - a;
      return `${R.label}${which}: ${Math.abs(d) < 0.25 ? 'about the same' : d < 0 ? 'fell' : 'rose'}, from ${a.toFixed(1)} to ${b.toFixed(1)} over ${p.length} sessions`;
    });
    $('progRateSum').textContent = said.length ? said.join('. ') + '.' : 'Journal ratings show here once notes with ratings are written during study sessions (for example with the note offered when a block ends).';
  },
  marker(shape, x, y) {
    // Numbers, not the strings the chart passes, so x + r adds instead of joining text.
    x = +x; y = +y;
    const r = 5;
    if (shape === 'circle') return `<circle cx="${x}" cy="${y}" r="${r}"/>`;
    if (shape === 'square') return `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}"/>`;
    if (shape === 'triangle') return `<path d="M${x} ${y - r - 1}L${x + r + 1} ${y + r}L${x - r - 1} ${y + r}Z"/>`;
    if (shape === 'down') return `<path d="M${x} ${+y + r + 1}L${+x + r + 1} ${y - r}L${x - r - 1} ${y - r}Z"/>`;
    return `<path d="M${x} ${y - r - 1}L${x + r + 1} ${y}L${x} ${y + r + 1}L${x - r - 1} ${y}Z"/>`;
  },
  chart(task, motion, log) {
    const s = this.series(task, log), err = lowerBetter(task), box = $('progChart'), legend = $('progLegend');
    const shown = SERIES.map(S => ({ ...S, pts: s[`${S.mode}|${motion}`] || [] })).filter(S => S.pts.length);
    legend.textContent = '';
    if (!shown.length) { box.innerHTML = `<p class="small text-body-secondary mb-0">No ${TASK_NAMES[task]} trials yet with the motion "${MOTION_NAMES[motion]}".</p>`; return; }
    const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const sess = [...new Set(shown.flatMap(S => S.pts.map(p => p.session)))].sort((a, b) => a - b);
    // Drawn at the width it is shown, so its 13 px text stays 13 px on a phone. Narrow
    // charts drop the end labels; the legend below names every line either way.
    const W = Math.max(280, Math.round(box.clientWidth - 18) || 640), wide = W >= 480;
    const H = wide ? 300 : 240, L = 46, R = wide ? 130 : 14, T = 16, B = 46, iw = W - L - R, ih = H - T - B;
    const vals = shown.flatMap(S => S.pts.map(p => p.value)), dp = task === 'change';
    // d′ can be below zero: the scale runs from the lowest whole number (0 at most) to 3 or more.
    const bot = dp ? Math.min(0, Math.floor(Math.min(...vals))) : 0;
    const top = dp ? Math.max(3, Math.ceil(Math.max(...vals))) : task === 'threshold' ? Math.max(10, Math.ceil(Math.max(...vals) / 5) * 5) : err ? Math.max(30, Math.ceil(Math.max(...vals) / 10) * 10) : 100;
    const X = sv => sess.length === 1 ? L + iw / 2 : L + iw * sess.indexOf(sv) / (sess.length - 1), Y = v => T + ih * (1 - (v - bot) / (top - bot));
    const title = `${cap1(TASK_NAMES[task])}, ${MOTION_NAMES[motion]}: ${dp ? 'd′' : task === 'threshold' ? 'threshold in degrees' : err ? 'mean angle error' : 'percent correct'} per session`;
    const desc = shown.map(S => this.sentence(task, S.mode, motion, S.pts)).join(' ');
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = bot + (top - bot) * i / 4, y = Y(v);
      g += `<line class="grid" x1="${L}" x2="${L + iw}" y1="${y}" y2="${y}"/><text class="tick" x="${L - 8}" y="${y + 4}" text-anchor="end">${dp ? noNegZero(v.toFixed(1)) : Math.round(v) + (err ? '°' : '%')}</text>`;
    }
    for (const sv of sess) g += `<text class="tick" x="${X(sv)}" y="${T + ih + 18}" text-anchor="middle">${sv}</text>`;
    g += `<text class="tick" x="${L + iw / 2}" y="${H - 6}" text-anchor="middle">Session</text>`;
    // Direct labels at each line's end, nudged apart so they never overlap.
    const ends = shown.map(S => ({ S, y: Y(S.pts[S.pts.length - 1].value) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    for (const S of shown) {
      const pts = S.pts.map(p => [X(p.session), Y(p.value), p]);
      g += `<g class="series s-${S.mode}">`;
      if (pts.length > 1) g += `<polyline fill="none" stroke-width="2" ${S.dash ? `stroke-dasharray="${S.dash}"` : ''} points="${pts.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}"/>`;
      for (const [x, y, p] of pts) g += `<g class="pt"><title>${esc(cap1(MODE_NAMES[S.mode]))}, session ${p.session}: ${this.fmt(task, p.value)}, ${p.n} trial${p.n === 1 ? '' : 's'}</title>${this.marker(S.shape, x.toFixed(1), y.toFixed(1))}</g>`;
      const end = ends.find(e => e.S === S), last = pts[pts.length - 1];
      g += '</g>';
      if (wide) g += `<text class="lab" x="${last[0] + 10}" y="${end.y + 4}">${esc(cap1(MODE_NAMES[S.mode]))}</text>`;
    }
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="progSvgT progSvgD" class="prog-svg"><title id="progSvgT">${esc(title)}</title><desc id="progSvgD">${esc(desc)}</desc>${g}</svg>`;
    for (const S of shown) {
      const li = document.createElement('li');
      li.innerHTML = `<svg width="34" height="14" viewBox="0 0 34 14" aria-hidden="true" class="s-${S.mode}"><line x1="1" x2="33" y1="7" y2="7" stroke-width="2" ${S.dash ? `stroke-dasharray="${S.dash}"` : ''}/>${this.marker(S.shape, 17, 7)}</svg>`;
      li.append(document.createTextNode(` ${cap1(MODE_NAMES[S.mode])}`));
      legend.append(li);
    }
  },
  say() {
    const log = this.log();
    if (!log.length) { Announce.say('No study trials yet.', 'progress', true); return; }
    const lines = Object.keys(TASK_NAMES).flatMap(t => this.summaries(t, log));
    // Effective throughput for every task with trials, all sessions together where there are several.
    const tp = Object.keys(TASK_NAMES).flatMap(t => Throughput.lines(t, Throughput.groups(t, log)));
    if (tp.length) lines.push('Effective throughput.', ...tp);
    Announce.say(lines.join(' '), 'progress', true);
  }
};
