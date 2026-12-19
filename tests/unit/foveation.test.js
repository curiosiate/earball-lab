/* The foveation warp of ScanSynth.fovPos, which column each sweep step plays, and the split
   ranges it works within. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ScanSynth } from '../../assets/js/synth.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);
const steps = (lo, hi, dir, a, dense) => Array.from({ length: hi - lo + 1 }, (_, i) => ScanSynth.fovPos(i, lo, hi, dir, a, dense));

test('with no foveation every step plays its own column', () => {
  for (const dense of ['mid', 'start', 'end']) for (const [lo, hi] of [[0, 63], [10, 41], [5, 5]]) {
    steps(lo, hi, 1, 0, dense).forEach((x, i) => close(x, lo + i, 1e-9, `${dense} right`));
    steps(lo, hi, -1, 0, dense).forEach((x, i) => close(x, hi - i, 1e-9, `${dense} left`));
  }
});

test('the warp keeps the sweep inside its columns, in order, and mirrors by direction', () => {
  for (const a of [0.4, 0.7]) for (const dense of ['mid', 'start', 'end']) {
    const right = steps(0, 63, 1, a, dense), left = steps(0, 63, -1, a, dense);
    for (let i = 1; i < 64; i++) assert.ok(right[i] > right[i - 1], `${dense} ${a}: rises`);
    assert.ok(right[0] >= -0.5 && right[63] <= 63.5);
    right.forEach((x, i) => close(left[i], 63 - x, 1e-9, 'leftward is the mirror'));
  }
  // 'end' is the mirror of 'start' within the same columns.
  const s = steps(0, 31, 1, 0.7, 'start'), e = steps(0, 31, 1, 0.7, 'end');
  s.forEach((x, i) => close(e[31 - i], 31 - x, 1e-9));
  // 'mid' is symmetric about the field centre.
  const m = steps(0, 63, 1, 0.4, 'mid');
  m.forEach((x, i) => close(x + m[63 - i], 63, 1e-9));
});

test('the centre is 1 / (1 - a) times denser, the far end 1 + 2a times sparser', () => {
  for (const a of [0.4, 0.7]) {
    const K = 400, m = steps(0, K - 1, 1, a, 'mid');
    close(m[K / 2] - m[K / 2 - 1], 1 - a, 1e-3, `centre spacing at a = ${a}`);
    close(m[K - 1] - m[K - 2], 1 + 2 * a, 0.05, `edge spacing at a = ${a}`);
    const st = steps(0, K - 1, 1, a, 'start');
    close(st[1] - st[0], 1 - a, 1e-3, 'densest where a split stream begins');
  }
});

test('which end of a split stream is densest, and the split ranges', () => {
  assert.equal(ScanSynth.fovDense('outward'), 'start');
  assert.equal(ScanSynth.fovDense('alternate'), 'start');
  assert.equal(ScanSynth.fovDense('inward'), 'end');
  assert.equal(ScanSynth.fovDense('parallel'), null);
  assert.deepEqual(ScanSynth.splitRanges({ w0: 0, w1: 63, spat: 'outward', sov: 0 }), [{ lo: 0, hi: 31, dir: -1 }, { lo: 32, hi: 63, dir: 1 }]);
  assert.deepEqual(ScanSynth.splitRanges({ w0: 0, w1: 63, spat: 'inward', sov: 0 }), [{ lo: 0, hi: 31, dir: 1 }, { lo: 32, hi: 63, dir: -1 }]);
  assert.deepEqual(ScanSynth.splitRanges({ w0: 0, w1: 63, spat: 'parallel', sov: 10 }), [{ lo: 0, hi: 34, dir: 1 }, { lo: 29, hi: 63, dir: 1 }]);
  assert.deepEqual(ScanSynth.splitRanges({ w0: 0, w1: 63, spat: 'mirrored', sov: -10 }), [{ lo: 0, hi: 28, dir: -1 }, { lo: 35, hi: 63, dir: 1 }]);
});

test('a frame sweep plays the warped columns in time with the uniform one', () => {
  // The same K steps, so the same sweep time; only the columns read change.
  const sr = 8000, run = fovea => {
    const s = new ScanSynth(sr), cols = [];
    s.emit = ev => { if (ev.type === 'col') cols.push(ev.x != null ? ev.x : ev.col); };
    s.setParams({ cols: 32, rows: 8, T: 0.5, fl: 500, fh: 3000, mode: 'frame', w0: 0, w1: 31, tick: false, fov: 66, pano: false, ...(fovea ? { fovea } : {}) });
    const L = new Float32Array(sr), R = new Float32Array(sr);
    s.process(L, R, sr / 2 + 1, 0);
    return cols;
  };
  const uni = run(0), fov = run(0.7);
  assert.equal(uni.length, fov.length);
  assert.deepEqual(uni.slice(0, 32), Array.from({ length: 32 }, (_, i) => i));
  steps(0, 31, 1, 0.7, 'mid').forEach((x, i) => close(fov[i], x, 1e-9));
});
