/* The picture-shift estimator of shift.js: a known synthetic shift is recovered to within
   0.2 of a column, no shift gives about 0, and noise, a HUD overlay and a featureless
   picture behave as documented. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateShift, MIN_CONF } from '../../assets/js/shift.js';
import { seededRng } from '../../assets/js/study/design.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} is not within ${tol} of ${b}`);

// A smooth random texture, the same on every call with the same seed: a sum of sinusoids
// in x and y, with a few soft blobs, brightness 0 to 1.
function texture(seed) {
  const rnd = seededRng(seed), waves = [], blobs = [];
  for (let i = 0; i < 12; i++) waves.push({ fx: (rnd() * 2 - 1) * 0.35, fy: (rnd() * 2 - 1) * 0.35, ph: rnd() * 6.283, a: 0.5 + rnd() });
  for (let i = 0; i < 10; i++) blobs.push({ x: rnd() * 200 - 50, y: rnd() * 100 - 20, r: 2 + rnd() * 6, a: rnd() < 0.5 ? -1 : 1 });
  return (x, y) => {
    let v = 0;
    for (const w of waves) v += w.a * Math.sin(w.fx * x + w.fy * y + w.ph);
    for (const b of blobs) v += 2 * b.a * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r));
    return 1 / (1 + Math.exp(-v / 2));
  };
}
// The texture sampled onto a w × h grid as a camera or a scaled canvas would: each cell the
// mean of 4 × 4 points across it, the picture moved by (dx, dy) cells.
function grid(f, w, h, dx = 0, dy = 0, noise = 0, rnd = Math.random) {
  const g = new Float32Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let a = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) a += f(c + (i + 0.5) / 4 - dx, r + (j + 0.5) / 4 - dy);
    let v = a / 16;
    if (noise) { const u = Math.max(1e-9, rnd()), z = Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283 * rnd()); v = Math.min(1, Math.max(0, v + noise * z)); }
    g[r * w + c] = v;
  }
  return g;
}

test('a known horizontal shift is recovered to within 0.2 of a column', () => {
  for (const [w, h] of [[64, 64], [128, 64], [160, 120]]) for (const seed of [1, 2, 3]) {
    const f = texture(seed), a = grid(f, w, h);
    for (const dx of [-7.6, -2.5, -0.3, 0.4, 1, 3.3, 9.75]) {
      const e = estimateShift(a, grid(f, w, h, dx), w, h);
      close(e.dx, dx, 0.2, `${w}x${h} seed ${seed} dx ${dx}:`);
      assert.ok(e.conf > MIN_CONF, `confident at ${dx}`);
    }
  }
});

test('a known vertical shift is recovered too, and a diagonal one in both directions', () => {
  const w = 64, h = 64, f = texture(4), a = grid(f, w, h);
  for (const [dx, dy] of [[0, 2.4], [3.2, -1.7], [-5.5, 4.1]]) {
    const e = estimateShift(a, grid(f, w, h, dx, dy), w, h, { vertical: true });
    close(e.dx, dx, 0.25, `dx of (${dx}, ${dy})`);
    close(e.dy, dy, 0.25, `dy of (${dx}, ${dy})`);
  }
});

test('no shift gives about 0', () => {
  for (const seed of [5, 6]) {
    const f = texture(seed), a = grid(f, 64, 64);
    const same = estimateShift(a, new Float32Array(a), 64, 64, { vertical: true });
    close(same.dx, 0, 0.01, 'identical frames dx'); close(same.dy, 0, 0.01, 'identical frames dy');
    assert.ok(same.conf > 0.99);
    // Two frames of the same still scene with independent noise.
    const rnd = seededRng(seed + 100);
    const e = estimateShift(grid(f, 64, 64, 0, 0, 0.03, rnd), grid(f, 64, 64, 0, 0, 0.03, rnd), 64, 64);
    close(e.dx, 0, 0.1, 'still scene with noise');
  }
});

test('noise is tolerated: under 5% noise per cell the typical error stays within 0.3 of a column', () => {
  const rnd = seededRng(42), errs = [];
  for (let seed = 7; seed < 17; seed++) {
    const f = texture(seed);
    for (const dx of [-4.3, 2.6]) {
      const e = estimateShift(grid(f, 64, 64, 0, 0, 0.05, rnd), grid(f, 64, 64, dx, 0, 0.05, rnd), 64, 64);
      errs.push(Math.abs(e.dx - dx));
    }
  }
  errs.sort((a, b) => a - b);
  assert.ok(errs[errs.length >> 1] <= 0.3, `median error ${errs[errs.length >> 1]}`);
  assert.ok(errs[errs.length - 1] <= 1, `largest error ${errs[errs.length - 1]}`);
  // At the estimator's own resolution in the lab (160 × 120) the same noise matters less.
  const f = texture(21);
  for (const dx of [-6.2, 3.7]) {
    const e = estimateShift(grid(f, 160, 120, 0, 0, 0.05, rnd), grid(f, 160, 120, dx, 0, 0.05, rnd), 160, 120);
    close(e.dx, dx, 0.2, `160x120 with noise, dx ${dx}:`);
  }
});

test('pure noise and a flat picture give a low confidence, so they are not used', () => {
  const rnd = seededRng(9), noise = () => Float32Array.from({ length: 64 * 64 }, () => rnd());
  assert.ok(estimateShift(noise(), noise(), 64, 64).conf < MIN_CONF, 'unrelated noise frames');
  const flat = new Float32Array(64 * 64).fill(0.5);
  const e = estimateShift(flat, flat, 64, 64);
  assert.equal(e.conf, 0); assert.equal(e.dx, 0);
});

test('a fixed HUD band pulls the estimate toward zero, and the HUD mask removes it', () => {
  const w = 64, h = 64, f = texture(11), dx = 3;
  // A bright, high-contrast HUD in the top and bottom 15%, the same in both frames.
  const hud = g => { for (let r = 0; r < h; r++) if (r < 10 || r >= h - 10) for (let c = 0; c < w; c++) g[r * w + c] = (c >> 2) % 2 ? 1 : 0; return g; };
  const a = hud(grid(f, w, h)), b = hud(grid(f, w, h, dx));
  const raw = estimateShift(a, b, w, h), masked = estimateShift(a, b, w, h, { mask: 0.16 });
  assert.ok(Math.abs(raw.dx - dx) > 0.5, `unmasked HUD should bias the answer, got ${raw.dx}`);
  close(masked.dx, dx, 0.2, 'masked');
});
