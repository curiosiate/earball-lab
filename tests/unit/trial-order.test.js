/* The seeded trial order: the same seed gives the same block, the draws are balanced, runs are
   limited, practice draws from its own stream, and the counterbalancing designs are balanced. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from '../helpers/fake-dom.js';

installDom();
const { seededRng, Design } = await import('../../assets/js/study/design.js');
const { Study } = await import('../../assets/js/study/tasks.js');
const { Scene } = await import('../../assets/js/scene.js');

const count = (a, key = x => x) => a.reduce((m, x) => m.set(key(x), (m.get(key(x)) || 0) + 1), new Map());
const cfg = extra => ({ mode: 'live', split: 'off', mlayer: 'off', fovea: 'off', edges: 'off', practice: 0, n: 14, ...extra });

test('the seeded generator: same seed, same numbers; in [0, 1)', () => {
  const a = seededRng(42), b = seededRng(42), c = seededRng(43);
  const xa = Array.from({ length: 500 }, a), xb = Array.from({ length: 500 }, b), xc = Array.from({ length: 500 }, c);
  assert.deepEqual(xa, xb);
  assert.notDeepEqual(xa, xc);
  assert.ok(xa.every(x => x >= 0 && x < 1));
  const mean = xa.reduce((s, x) => s + x, 0) / xa.length;
  assert.ok(Math.abs(mean - 0.5) < 0.05);
  assert.equal(Design.parseSeed(' 2147483647 '), 2147483647);
  for (const bad of ['0', '2147483648', '-3', '1.5', 'abc', '', '12345678901']) assert.equal(Design.parseSeed(bad), null, bad);
  const s = Design.newSeed(); assert.ok(Number.isInteger(s) && s >= 1 && s <= 2147483647);
});

test('balanced draws: each value equally often, runs never longer than allowed', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const rnd = seededRng(seed), v = ['a', 'b', 'c', 'd'], out = Design.balanced(v, 22, rnd, 1);
    const n = [...count(out).values()];
    assert.ok(Math.max(...n) - Math.min(...n) <= 1, `seed ${seed}: counts ${n}`);
    assert.equal(Design.longestRun(out), 1);
    const coins = Design.balanced([true, false], 20, rnd, 3);
    assert.equal(coins.filter(Boolean).length, 10);
    assert.ok(Design.longestRun(coins) <= 3);
  }
});

test('a block is rebuilt exactly from its seed', () => {
  const c = cfg({ practice: 2, split: 'random', mlayer: 'random', fovea: 'on' });
  const a = Study.buildPlan(c, 123456), b = Study.buildPlan(c, 123456), other = Study.buildPlan(c, 123457);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.scored, other.scored);
  assert.equal(a.practice.length, 2); assert.equal(a.scored.length, 14);
  // Practice has its own stream: the scored list is the same with or without it.
  assert.deepEqual(Study.buildPlan(cfg({ practice: 0, split: 'random', mlayer: 'random', fovea: 'on' }), 123456).scored, a.scored);
});

test('targets, factors, change kinds, ball directions and sides are balanced', () => {
  const objs = Scene.objs.map(o => o.name);
  for (let seed = 1; seed <= 25; seed++) {
    const p = Study.buildPlan(cfg({ split: 'random', edges: 'random', fovea: 'on' }), seed).scored;
    // Targets: every object twice in 14, never the same twice running.
    assert.deepEqual([...count(p, t => t.target).values()], objs.map(() => 2));
    assert.equal(Design.longestRun(p, t => t.target), 1);
    // A random factor is on in exactly half, an 'on' factor in all, an 'off' one in none.
    assert.equal(p.filter(t => t.split).length, 7);
    assert.equal(p.filter(t => t.f.edges).length, 7);
    assert.ok(p.every(t => t.f.fovea === true && t.f.mlayer === false));
    assert.ok(Design.longestRun(p, t => t.split) <= 3);
    // Ball directions and threshold sides: 7 each way.
    assert.equal(p.filter(t => t.dir < 0).length, 7);
    assert.equal(p.filter(t => t.side < 0).length, 7);
    for (const t of p) {
      assert.ok(t.face >= 0 && t.face < 360);
      assert.ok(Math.abs(t.off) <= 20 && Math.abs(t.shift) >= 14 && Math.abs(t.shift) <= 22);
      assert.ok(Math.abs(t.off + t.shift) <= 28, 'a moved object stays in view');
    }
    // Change kinds in rounds of six: half catch trials, never more than four in a row.
    const k = Study.buildPlan(cfg({ n: 12 }), seed).scored.map(t => t.kind);
    assert.equal(k.filter(x => x === 'none').length, 6);
    for (const x of ['appear', 'vanish', 'move']) assert.equal(k.filter(y => y === x).length, 2);
    assert.ok(Design.longestRun(k, x => x === 'none') <= 4);
  }
});

test('a blind block draws its modes from the blind pool, balanced', () => {
  const p = Study.buildPlan(cfg({ mode: 'blind', n: 10 }), 7).scored;
  assert.deepEqual(Object.fromEntries(count(p, t => t.mode)), { frame: 5, live: 5 });
  assert.ok(Design.longestRun(p, t => t.mode) <= 3);
});

test('counterbalancing: ABBA for two, a balanced Latin square for more', () => {
  const two = Design.schedule(['A', 'B'], 4);
  assert.equal(two.design, 'ABBA');
  assert.deepEqual(two.rows, [['A', 'B', 'B', 'A'], ['B', 'A', 'A', 'B'], ['A', 'B', 'B', 'A'], ['B', 'A', 'A', 'B']]);
  for (const n of [3, 4, 5, 6]) {
    const sq = Design.williams(n), rows = sq.length;
    assert.equal(rows, n % 2 ? 2 * n : n);
    // Each condition once per row, and equally often in each position.
    for (const r of sq) assert.deepEqual([...r].sort(), [...Array(n).keys()]);
    for (let pos = 0; pos < n; pos++) assert.deepEqual([...count(sq.map(r => r[pos])).values()], Array(n).fill(rows / n));
    // Each condition follows each other condition equally often.
    const pairs = count(sq.flatMap(r => r.slice(1).map((c, i) => `${r[i]}>${c}`)));
    assert.equal(pairs.size, n * (n - 1));
    assert.equal(new Set(pairs.values()).size, 1);
  }
  const three = Design.schedule(['x', 'y', 'z'], 7);
  assert.equal(three.design, 'balanced Latin square');
  assert.equal(three.rows.length, 7);
  assert.deepEqual(three.rows[6], three.rows[0]);
});
