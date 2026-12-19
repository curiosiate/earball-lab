/* The threshold task's staircase: its step rules, its convergence on a simulated observer to
   the offset answered right about 70.7% of the time, and the psychometric fit. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from '../helpers/fake-dom.js';

installDom();
const { Stair } = await import('../../assets/js/study/staircase.js');
const { seededRng } = await import('../../assets/js/study/design.js');
const { stairScore } = await import('../../assets/js/study/progress.js');

test('1-up/2-down: two right make it smaller, one wrong makes it bigger, steps shrink after two reversals', () => {
  const s = Stair.create();
  assert.equal(s.level, Stair.START);
  Stair.update(s, true); assert.equal(s.level, 12, 'one right answer does not move it');
  Stair.update(s, true); assert.equal(s.level, 12 / 1.5);
  Stair.update(s, false); assert.equal(s.level, 8 * 1.5); assert.deepEqual(s.reversals, [8]);
  Stair.update(s, true); Stair.update(s, true);
  assert.deepEqual(s.reversals, [8, 12]);
  assert.equal(s.level, 12 / 1.2, 'the smaller step after the second reversal');
  // Held between MIN and MAX.
  const lo = Stair.create(); for (let i = 0; i < 60; i++) Stair.update(lo, true); assert.equal(lo.level, Stair.MIN);
  const hi = Stair.create(); for (let i = 0; i < 10; i++) Stair.update(hi, false); assert.equal(hi.level, Stair.MAX);
  // Replaying a block's answers rebuilds the same state.
  const r = Stair.replay([[12, true], [12, true], [8, false], [12, true], [12, true]]);
  assert.deepEqual(r.reversals, [8, 12]); assert.equal(r.n, 5);
});

// A simulated observer whose chance of answering right at offset x follows the lab's own
// two-choice Weibull function, with threshold alpha and slope beta.
const ALPHA = 4, BETA = 2.5;
const pRight = x => Stair.p(x, ALPHA, BETA);
// The offset this observer answers right 70.7% of the time, where 1-up/2-down settles.
const X707 = ALPHA * Math.pow(-Math.log(1 - (Math.SQRT1_2 - 0.5) / (0.5 - Stair.LAPSE)), 1 / BETA);

function runBlock(seed, trials) {
  const rnd = seededRng(seed), s = Stair.create(), rows = [];
  for (let t = 1; t <= trials; t++) {
    const level = s.level, correct = rnd() < pRight(level);
    rows.push({ session: 1, block: seed, trial: t, level_deg: level, correct, timed_out: false });
    Stair.update(s, correct);
  }
  return rows;
}

test('the staircase converges on the 70.7% point of a simulated observer', () => {
  // 200 simulated blocks of 80 trials, each scored as the lab scores a block.
  const ests = [];
  for (let seed = 1; seed <= 200; seed++) ests.push(stairScore(runBlock(seed, 80)) / X707);
  assert.ok(ests.every(e => Number.isFinite(e)), 'every 80-trial block gives an estimate');
  ests.sort((a, b) => a - b);
  const q = p => ests[Math.round(p * (ests.length - 1))];
  assert.ok(Math.abs(q(0.5) - 1) < 0.1, `median ${q(0.5)} of the 70.7% point`);
  assert.ok(q(0.1) > 0.6 && q(0.9) < 1.4, `10th to 90th percentile ${q(0.1)} to ${q(0.9)}`);
  // Pooled over many blocks, as the progress view pools a session's blocks.
  const pooled = stairScore([].concat(...Array.from({ length: 40 }, (_, b) => runBlock(1000 + b, 80)))) / X707;
  assert.ok(Math.abs(pooled - 1) < 0.1, `pooled ${pooled} of the 70.7% point`);
  // Too few trials for 6 reversals: no estimate yet.
  assert.equal(stairScore(runBlock(7, 6)), null);
});

test('the Weibull fit recovers the observer', () => {
  const rnd = seededRng(99), trials = [];
  for (let i = 0; i < 600; i++) { const x = 0.5 + rnd() * 11.5; trials.push([x, rnd() < pRight(x)]); }
  const f = Stair.fit(trials);
  assert.ok(Math.abs(f.alpha / ALPHA - 1) < 0.15, `alpha ${f.alpha}`);
  assert.ok(f.beta > 1.2 && f.beta < 5, `beta ${f.beta}`);
  const true75 = ALPHA * Math.pow(-Math.log(1 - 0.25 / (0.5 - Stair.LAPSE)), 1 / BETA);
  assert.ok(Math.abs(f.x75 / true75 - 1) < 0.15, `x75 ${f.x75} against ${true75}`);
  assert.equal(f.n, 600);
  assert.equal(Stair.fit([[3, true]]), null);
});
