/* d-prime and the criterion, the normal distribution helpers, mutual information with the
   Miller-Madow correction, circular error bits, the bootstrap and the learning-curve fit. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { zOf, phiOf, hBin, sdtScores, Info, bootstrap, fitExp, log2 } from '../../assets/js/study/statistics.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);

test('z and Phi: known points, symmetry and inverses', () => {
  close(zOf(0.5), 0, 1e-9);
  close(zOf(0.975), 1.959964, 1e-5);
  close(zOf(0.01), -2.326348, 1e-5);
  for (const p of [0.001, 0.02, 0.3, 0.6, 0.99]) close(zOf(p), -zOf(1 - p), 1e-8, `z(${p})`);
  for (const x of [-2.5, -1, 0, 0.7, 1.96]) close(phiOf(x), 1 - phiOf(-x), 1e-7, `Phi(${x})`);
  close(phiOf(1.959964), 0.975, 2e-7);
  for (const p of [0.05, 0.3, 0.8]) close(phiOf(zOf(p)), p, 3e-7, `Phi(z(${p}))`);
  close(hBin(0.5), 1, 1e-12); assert.equal(hBin(0), 0); assert.equal(hBin(1), 0);
});

const sdtRows = (hits, misses, fas, crs) => [].concat(
  Array(hits).fill({ sdt: 'hit' }), Array(misses).fill({ sdt: 'miss' }), Array(fas).fill({ sdt: 'fa' }), Array(crs).fill({ sdt: 'cr' }));

test("d' uses the log-linear correction, and the criterion c follows from it", () => {
  const s = sdtScores(sdtRows(8, 2, 3, 7));
  close(s.H, 8.5 / 11, 1e-12); close(s.F, 3.5 / 11, 1e-12);
  close(s.d, zOf(8.5 / 11) - zOf(3.5 / 11), 1e-12);
  assert.equal(s.hits, 8); assert.equal(s.fas, 3); assert.equal(s.nS, 10); assert.equal(s.nN, 10);
  close(s.hitRate, 0.8, 1e-12); close(s.faRate, 0.3, 1e-12);
  // Perfect answers stay finite, and equal hit and false-alarm rates give 0.
  assert.ok(Number.isFinite(sdtScores(sdtRows(10, 0, 0, 10)).d));
  close(sdtScores(sdtRows(5, 5, 5, 5)).d, 0, 1e-12);
  // c is 0 for a symmetric observer, above 0 when "nothing changed" is the habit.
  close(Info.criterion(0.8, 0.2), 0, 1e-9);
  assert.ok(Info.criterion(0.4, 0.05) > 0);
  assert.ok(Info.criterion(0.95, 0.6) < 0);
  // Without both change and catch trials there is no score.
  assert.equal(sdtScores(sdtRows(4, 1, 0, 0)), null);
  assert.equal(sdtScores(sdtRows(0, 0, 2, 3)), null);
});

test("bits from d' and from two-choice accuracy", () => {
  close(Info.dprimeBits(0), 0, 1e-12);
  let prev = 0;
  for (const d of [0.5, 1, 2, 3, 4]) { const b = Info.dprimeBits(d); assert.ok(b > prev && b < 1, `bits at d' ${d}`); prev = b; }
  close(Info.dprimeBits(2), 1 - hBin(phiOf(-1)), 1e-12);
  close(Info.twoChoiceBits(0.8), 1 - hBin(0.8), 1e-12);
  close(Info.twoChoiceBits(0.5), 0, 1e-12);
});

test('mutual information: the plug-in estimate and the Miller-Madow correction', () => {
  // Every one of 4 items answered right, 5 times each: log2 4 bits, corrected by the cells seen.
  const perfect = [];
  for (const x of ['a', 'b', 'c', 'd']) for (let i = 0; i < 5; i++) perfect.push([x, x]);
  const m = Info.mi(perfect, 4, 4), N = 20;
  close(m.plugin, 2, 1e-12);
  assert.deepEqual([m.mx, m.my, m.mxy, m.n], [4, 4, 4, N]);
  close(m.mm, 2 + ((4 - 1) + (4 - 1) - (4 - 1)) / (2 * N * Math.LN2), 1e-12);
  close(m.bias, (4 - 1) * (4 - 1) / (2 * N * Math.LN2), 1e-12);
  // Answers unrelated to what was shown: the plug-in figure is above 0 (its upward bias),
  // and the correction brings it down.
  const noise = [['a', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'b'], ['a', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'b']];
  const n2 = Info.mi(noise, 2, 2);
  close(n2.plugin, 0, 1e-12);
  close(n2.mm, ((2 - 1) + (2 - 1) - (4 - 1)) / (2 * 8 * Math.LN2), 1e-12);
  // A hand-worked confusion: shown a three times (answered a, a, b) and b once (answered b).
  const h = m2 => { let s = 0; for (const c of m2) { const p = c / 4; s -= p * log2(p); } return s; };
  const pairs = [['a', 'a'], ['a', 'a'], ['a', 'b'], ['b', 'b']];
  close(Info.mi(pairs).plugin, h([3, 1]) + h([2, 2]) - h([2, 1, 1]), 1e-12);
  assert.equal(Info.mi([]), null);
});

test('circular error bits: a steady offset costs nothing, wrapping is understood', () => {
  // The same 10 degree offset every time: no spread, held at the 1 degree resolution.
  const steady = Info.pointBits(Array(12).fill(10));
  close(steady.sd, 0, 1e-4);
  close(steady.bits, log2(360 / Info.EFF), 1e-9);
  close(steady.max, log2(360 / Info.EFF), 1e-12);
  // Errors of plus and minus x: R = cos x, so the spread is sqrt(-2 ln cos x).
  const x = 20, sd = Info.circSd([x, -x, x, -x]);
  close(sd, Math.sqrt(-2 * Math.log(Math.cos(x * Math.PI / 180))) * 180 / Math.PI, 1e-9);
  close(Info.pointBits([x, -x]).bits, log2(360 / (Info.EFF * sd)), 1e-9);
  // 179 and -179 are 2 degrees apart on the circle, not 358.
  assert.ok(Info.circSd([179, -179, 179, -179]) < 1.5);
  // Answers spread evenly round the circle carry nothing.
  const even = Array.from({ length: 36 }, (_, i) => i * 10);
  assert.equal(Info.pointBits(even).bits, 0);
  assert.equal(Info.pointBits([]), null);
});

test('the bootstrap is seeded, so the interval is the same every time', () => {
  const rows = [3, 5, 8, 2, 9, 4, 7, 6, 5, 4];
  const mean = s => s.reduce((a, b) => a + b, 0) / s.length;
  const a = bootstrap(rows, mean), b = bootstrap(rows, mean);
  assert.deepEqual(a, b);
  assert.ok(a.lo < mean(rows) && mean(rows) < a.hi);
  assert.ok(a.lo >= 2 && a.hi <= 9);
  assert.equal(bootstrap([], mean), null);
  // A statistic that is mostly undefined gives no interval.
  assert.equal(bootstrap(rows, () => null), null);
});

test('the learning curve recovers a known exponential approach', () => {
  const start = 40, asym = 10, tau = 2.5;
  const pts = [1, 2, 3, 4, 5, 6, 7, 8].map(s => [s, asym + (start - asym) * Math.exp(-(s - 1) / tau)]);
  const f = fitExp(pts);
  close(f.start, start, 0.5); close(f.asym, asym, 0.5); close(f.tau, tau, 0.15); close(f.r2, 1, 1e-4);
  assert.equal(f.n, 8);
  assert.equal(fitExp(pts.slice(0, 3)), null);
});
