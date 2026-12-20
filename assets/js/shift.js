/* Self-motion from the picture: how far the whole picture slid between two frames,
   for sources with no heading of their own (a shared screen or window, and a camera or
   video without the gyro). Pure arithmetic on brightness grids, with no page access, so
   the unit tests load it directly.

   The method, in plain terms: each grid is cut into a few horizontal strips; each strip
   is averaged down its height into one row of numbers (its column profile), and the
   profile is differenced across each column (the next column minus the one before), so a
   flat area counts for nothing, only edges are matched, and noise is evened out a little. The two frames' differenced profiles are then compared at every
   whole-column offset up to a limit (a normalised cross-correlation, the strips summed),
   the best offset is taken, and a parabola through the scores at that offset and its two
   neighbours places the peak between columns. The vertical shift is the same with the
   grid cut into vertical strips. With both on, a second pass matches each strip of the new
   frame against the strip the first pass says it came from, so a diagonal move is not
   mistaken for a change of content. This is a 1-D cross-correlation, not a full 2-D one,
   so it costs a few tens of thousands of multiplications per frame.

   What it cannot know (said on how-it-works.html as well): it measures one shift for the
   whole picture, so nearer things sliding faster than far ones (parallax) give a compromise;
   a fixed overlay such as a game's HUD pulls the answer toward zero unless masked; a scene
   cut or a flash has no true shift, which shows as a low confidence; and a picture with
   little texture (a plain sky, a fade to black) has no edges to match. */

// The default largest shift looked for, as a fraction of the width or height.
export const MAX_FRAC = 0.25;
// Below this confidence (the normalised correlation at the peak, 0 to 1) the answer is not used.
export const MIN_CONF = 0.3;

/* The differenced profiles of one grid along one axis.
   grid: Float32Array w × h, row by row. axis 'x' averages each strip's rows into a column
   profile (for the horizontal shift); 'y' averages each strip's columns into a row profile.
   lo..hi: the rows kept after the HUD mask (both axes). across: how many rows (axis 'x') or
   columns (axis 'y') every strip is moved by, to follow the other axis's shift; the caller
   keeps it inside the grid. span (axis 'y' only): how many columns the strips cover. Returns an array of strips, each a Float32Array of central
   differences, d[i] = p[i + 2] − p[i] (centred on i + 1). */
function diffProfiles(grid, w, h, axis, lo, hi, strips, across = 0, span = w) {
  const out = [];
  if (axis === 'x') {
    const n = hi - lo, S = Math.max(1, Math.min(strips, n));
    for (let s = 0; s < S; s++) {
      const r0 = lo + across + Math.floor(s * n / S), r1 = lo + across + Math.floor((s + 1) * n / S), p = new Float32Array(w);
      for (let r = r0; r < r1; r++) { const o = r * w; for (let c = 0; c < w; c++) p[c] += grid[o + c]; }
      const d = new Float32Array(Math.max(0, w - 2)), k = 1 / Math.max(1, r1 - r0);
      for (let c = 0; c < w - 2; c++) d[c] = (p[c + 2] - p[c]) * k;
      out.push(d);
    }
  } else {
    const n = hi - lo, cw = Math.min(span, w - across), S = Math.max(1, Math.min(strips, cw)), c00 = across;
    for (let s = 0; s < S; s++) {
      const c0 = c00 + Math.floor(s * cw / S), c1 = c00 + Math.floor((s + 1) * cw / S), p = new Float32Array(n);
      for (let r = 0; r < n; r++) { const o = (lo + r) * w; let a = 0; for (let c = c0; c < c1; c++) a += grid[o + c]; p[r] = a; }
      const d = new Float32Array(Math.max(0, n - 2)), k = 1 / Math.max(1, c1 - c0);
      for (let r = 0; r < n - 2; r++) d[r] = (p[r + 2] - p[r]) * k;
      out.push(d);
    }
  }
  return out;
}

/* The best offset between two sets of differenced profiles, with sub-column refinement.
   Positive: the second set is the first moved toward higher indices (rightward, or down).
   Returns { shift, conf }; conf is 0 when there is no texture to match. */
export function bestOffset(A, B, maxLag) {
  const n = A[0] ? A[0].length : 0, L = Math.max(1, Math.min(maxLag, n - 2));
  if (n < 3) return { shift: 0, conf: 0 };
  const score = new Float64Array(2 * L + 1);
  for (let s = -L; s <= L; s++) {
    let num = 0, ea = 0, eb = 0;
    const x0 = Math.max(0, -s), x1 = Math.min(n, n - s);
    for (let k = 0; k < A.length; k++) {
      const a = A[k], b = B[k];
      for (let x = x0; x < x1; x++) { const u = a[x], v = b[x + s]; num += u * v; ea += u * u; eb += v * v; }
    }
    score[s + L] = ea > 1e-12 && eb > 1e-12 ? num / Math.sqrt(ea * eb) : 0;
  }
  let best = L;
  for (let i = 0; i < score.length; i++) if (score[i] > score[best]) best = i;
  const conf = Math.max(0, score[best]);
  if (conf <= 0) return { shift: 0, conf: 0 };
  // [WHY] A parabola through the peak and its two neighbours places it between columns;
  // at the end of the search range there is no outer neighbour, so it stays whole.
  let frac = 0;
  if (best > 0 && best < score.length - 1) {
    const a = score[best - 1], b = score[best], c = score[best + 1], den = a - 2 * b + c;
    if (den < 0) frac = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den));
  }
  return { shift: best - L + frac, conf };
}

/* The shift of the whole picture from prev to cur, in grid cells.
   prev, cur: Float32Array brightness grids of w × h, row by row.
   opt.mask: the fraction of rows left out at the top and again at the bottom (a HUD mask),
   0 to 0.4. opt.vertical: also estimate the vertical shift. opt.maxFrac: the largest shift
   looked for, as a fraction of the size. opt.strips: how many strips (default 4).
   Returns { dx, dy, conf, confY }: dx positive when the picture moved right (cur[x] ≈
   prev[x − dx]), dy positive when it moved down; conf and confY from 0 (no match) to 1. */
export function estimateShift(prev, cur, w, h, opt = {}) {
  const mask = Math.max(0, Math.min(0.4, opt.mask || 0)), strips = opt.strips || 4, mf = opt.maxFrac || MAX_FRAC;
  const lo = Math.round(h * mask), hi = Math.max(lo + 1, h - Math.round(h * mask));
  const lagX = Math.round(w * mf), lagY = Math.round((hi - lo) * mf);
  const horiz = (oy = 0) => {
    // The new frame's strips sit oy rows lower; both frames keep only rows that exist in both.
    const a = Math.max(lo, lo - oy), b = Math.min(hi, hi - oy);
    if (b - a < 2) return { shift: 0, conf: 0 };
    return bestOffset(diffProfiles(prev, w, h, 'x', a, b, strips), diffProfiles(cur, w, h, 'x', a, b, strips, oy), lagX);
  };
  const vert = (ox = 0) => {
    // Both frames' strips cover w − |ox| columns, the new frame's ox columns further right.
    const n = w - Math.abs(ox);
    if (n < 4) return { shift: 0, conf: 0 };
    return bestOffset(diffProfiles(prev, w, h, 'y', lo, hi, strips, Math.max(0, -ox), n), diffProfiles(cur, w, h, 'y', lo, hi, strips, Math.max(0, ox), n), lagY);
  };
  let X = horiz();
  const out = { dx: X.shift, dy: 0, conf: X.conf, confY: 0 };
  if (opt.vertical && hi - lo >= 6) {
    let Y = vert(Math.round(X.shift));
    // [WHY] Column profiles of a picture that also moved up or down compare different rows;
    // a second pass with each strip followed by the vertical shift found removes that.
    if (Math.round(Y.shift) !== 0 && Y.conf >= MIN_CONF) { X = horiz(Math.round(Y.shift)); Y = vert(Math.round(X.shift)); }
    Object.assign(out, { dx: X.shift, conf: X.conf, dy: Y.shift, confY: Y.conf });
  }
  return out;
}
