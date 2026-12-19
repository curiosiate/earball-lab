/* Effective throughput: bits per trial for each task, the minimum trial counts below which a
   figure is withheld, bits per second, the groups and the CSV columns. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from '../helpers/fake-dom.js';

installDom();
const { Throughput, TP_MIN } = await import('../../assets/js/study/throughput.js');
const { Info, hBin, sdtScores, log2 } = await import('../../assets/js/study/statistics.js');
const { Scene } = await import('../../assets/js/scene.js');

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);
const OBJS = Scene.objs.map(o => o.name);
const row = (extra) => ({ task: 'identify', mode: 'live', motion: 'active', session: 1, practice: false, timed_out: false,
  listen_ms: 2000, trial_ms: 4000, raw_px_s: 4096, pitch_limit_rows: 36.2, ...extra });

test('identify: Miller-Madow mutual information, capped at log2 of the objects', () => {
  // Each object shown 5 times; one in five answers is the next object along.
  const rows = [];
  OBJS.forEach((t, i) => { for (let k = 0; k < 5; k++) rows.push(row({ target: t, answer: k === 0 ? OBJS[(i + 1) % OBJS.length] : t })); });
  const tp = Throughput.compute('identify', rows);
  const m = Info.mi(rows.map(r => [r.target, r.answer]), OBJS.length, OBJS.length);
  assert.equal(tp.status, 'ok');
  close(tp.bits, Math.max(0, Math.min(log2(OBJS.length), m.mm)), 1e-12);
  close(tp.plugin, m.plugin, 1e-12);
  close(tp.max, log2(OBJS.length), 1e-12);
  assert.ok(tp.lo <= tp.bits && tp.bits <= tp.hi, 'the interval holds the estimate');
  // Bits per second over the mean listening time and the mean whole trial.
  close(tp.perListen, tp.bits / 2, 1e-12); close(tp.perTotal, tp.bits / 4, 1e-12);
  close(tp.rawPx, 4096, 1e-9); close(tp.pitchLimit, 36.2, 1e-9);
});

test('identify: withheld, with the reason, until every object was shown enough', () => {
  const rows = [];
  OBJS.forEach((t, i) => { for (let k = 0; k < (i === 3 ? TP_MIN.identifyPer - 1 : TP_MIN.identifyPer); k++) rows.push(row({ target: t, answer: t })); });
  const tp = Throughput.compute('identify', rows);
  assert.equal(tp.status, 'refused');
  assert.equal(tp.bits, null);
  assert.match(tp.reason, new RegExp(`at least ${TP_MIN.identifyPer} times; the ${OBJS[3]} was shown ${TP_MIN.identifyPer - 1} times`));
});

test('pointing: bits from the circular spread of the signed errors', () => {
  const errs = [5, -12, 8, 3, -4, 15, -9, 2, 0, -6, 11];
  const tp = Throughput.compute('locate', errs.map(e => row({ task: 'locate', signed_error_deg: e })));
  assert.equal(tp.status, 'ok');
  close(tp.bits, Info.pointBits(errs).bits, 1e-12);
  close(tp.sd, Info.circSd(errs), 1e-12);
  const few = Throughput.compute('imagery', errs.slice(0, TP_MIN.point - 1).map(e => row({ task: 'imagery', signed_error_deg: e })));
  assert.equal(few.status, 'refused');
  assert.match(few.reason, /at least 10 answered trials; there are 9/);
});

test("change detection: bits from d', with the criterion", () => {
  const rows = [];
  const add = (sdt, n) => { for (let i = 0; i < n; i++) rows.push(row({ task: 'change', sdt })); };
  add('hit', 8); add('miss', 2); add('fa', 2); add('cr', 8);
  const tp = Throughput.compute('change', rows), s = sdtScores(rows);
  close(tp.d, s.d, 1e-12);
  close(tp.bits, Info.dprimeBits(s.d), 1e-12);
  close(tp.c, 0, 1e-9, 'a symmetric observer');
  assert.equal(tp.max, 1);
  const short = Throughput.compute('change', rows.slice(0, 15));
  assert.equal(short.status, 'refused');
});

test('motion direction: a binary channel at the share answered right, never below 0', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row({ task: 'motion', correct: i < 8 }));
  close(Throughput.compute('motion', rows).bits, 1 - hBin(0.8), 1e-12);
  const worse = Array.from({ length: 10 }, (_, i) => row({ task: 'motion', correct: i < 3 }));
  assert.equal(Throughput.compute('motion', worse).bits, 0);
});

test('threshold: never computed, and why', () => {
  const tp = Throughput.compute('threshold', [row({ task: 'threshold' })]);
  assert.equal(tp.status, 'refused');
  assert.match(tp.reason, /staircase keeps you near 71% right/);
});

test('per second needs every trial timed; groups add all sessions together; CSV columns', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row({ task: 'motion', correct: i % 3 > 0, listen_ms: i === 4 ? null : 1500 }));
  const tp = Throughput.compute('motion', rows);
  assert.equal(tp.perListen, undefined);
  assert.match(tp.timeNote, /listening and trial times/);
  const log = [];
  for (const session of [1, 2]) for (let i = 0; i < 10; i++) log.push(row({ task: 'motion', session, correct: i % 4 > 0 }));
  log.push(row({ task: 'motion', session: 2, practice: true, correct: true }));
  const gs = Throughput.groups('motion', log);
  assert.deepEqual(gs.map(g => g.session), [1, 2, null]);
  assert.equal(gs[2].rows.length, 20, 'practice trials are left out');
  const csv = Throughput.csv(log).split('\r\n');
  assert.equal(csv[0], Throughput.COLS.join(','));
  assert.equal(csv[0], 'task,mode,motion,session,trials,status,reason,bits_per_trial,ci_low,ci_high,plugin_bits,max_bits,bits_per_listen_s,bits_per_total_s,mean_listen_s,mean_trial_s,raw_px_per_s,pitch_limit_rows,d_prime,criterion_c,circular_sd_deg');
  assert.ok(csv.some(l => l.startsWith('motion,live,active,all,20,ok,')));
});
