/* Information and small-sample statistics: z and Phi of the normal distribution, d-prime and
   the criterion for change detection, mutual information with the Miller-Madow correction,
   circular spread and bits for pointing, the percentile bootstrap and the learning-curve
   fit. Pure functions, with no page or storage. */

import { seededRng } from './design.js';

/* The inverse of the standard normal distribution function, z(p), by P. J. Acklam's rational
   approximation (relative error below 1.2e-9), for d′. */
export function zOf(p) {
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const lo = 0.02425;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - lo) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
/* d′ and the criterion from signal detection theory (Green and Swets, 1966; Macmillan and
   Creelman, 2005), with the log-linear correction (Hautus, 1995).
   Change detection scores. A change trial answered "changed" (any of 2 to 5) is a hit, else a
   miss; a catch trial answered "changed" is a false alarm, else a correct rejection. With the
   log-linear correction, H = (hits + 0.5) / (change trials + 1) and F = (false alarms + 0.5) /
   (catch trials + 1), so neither is ever 0 or 1, and d′ = z(H) − z(F). Timed-out trials are
   left out. null until there is at least one change trial and one catch trial. */
export function sdtScores(rows) {
  const S = rows.filter(r => r.sdt === 'hit' || r.sdt === 'miss'), N = rows.filter(r => r.sdt === 'fa' || r.sdt === 'cr');
  if (!S.length || !N.length) return null;
  const hits = S.filter(r => r.sdt === 'hit').length, fas = N.filter(r => r.sdt === 'fa').length;
  const H = (hits + 0.5) / (S.length + 1), F = (fas + 0.5) / (N.length + 1);
  return { d: zOf(H) - zOf(F), H, F, hits, fas, nS: S.length, nN: N.length, hitRate: hits / S.length, faRate: fas / N.length };
}

const LOG2E = 1 / Math.LN2;
export const log2 = x => Math.log(x) * LOG2E;
// The binary entropy h(p) in bits.
export const hBin = p => p <= 0 || p >= 1 ? 0 : -(p * log2(p) + (1 - p) * log2(1 - p));
/* The standard normal distribution function Φ, from the error function approximation 7.1.26
   of Abramowitz and Stegun (absolute error below 1.5e-7). */
export function phiOf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
// Information measures and the criterion.
export const Info = {
  /* Mutual information (Shannon, 1948), the information transfer of a confusion matrix
     (Miller and Nicely, 1955), with the Miller–Madow bias correction (Miller, 1955).
     Mutual information between what was shown and what was answered, from pairs [shown,
     answered], in bits. plugin is the straight estimate from the confusion matrix, which is
     biased upward with few trials; mm adds the Miller–Madow correction to each entropy,
     H + (m − 1) / (2 N ln 2) with m the cells seen, so the information gets
     ((mx − 1) + (my − 1) − (mxy − 1)) / (2 N ln 2). bias is the first-order upward bias that
     guessing alone would show, (Kx − 1)(Ky − 1) / (2 N ln 2) for Kx shown and Ky possible answers. */
  mi(pairs, kx, ky) {
    const N = pairs.length; if (!N) return null;
    const cx = new Map(), cy = new Map(), cxy = new Map();
    for (const [x, y] of pairs) { cx.set(x, (cx.get(x) || 0) + 1); cy.set(y, (cy.get(y) || 0) + 1); const k = x + '\u0000' + y; cxy.set(k, (cxy.get(k) || 0) + 1); }
    const H = m => { let h = 0; for (const c of m.values()) { const p = c / N; h -= p * log2(p); } return h; };
    const plugin = H(cx) + H(cy) - H(cxy);
    const corr = ((cx.size - 1) + (cy.size - 1) - (cxy.size - 1)) / (2 * N * Math.LN2);
    const Kx = kx || cx.size, Ky = ky || cy.size;
    return { plugin, mm: plugin + corr, n: N, mx: cx.size, my: cy.size, mxy: cxy.size, bias: (Kx - 1) * (Ky - 1) / (2 * N * Math.LN2) };
  },
  /* Pointing: the spread of the signed errors on the circle. R is the length of the mean
     unit vector of the errors; the circular standard deviation is sqrt(−2 ln R) (Mardia and
     Jupp, 1999). Unlike the
     RMS of the wrapped error, it leaves out a steady offset (pointing 10° right every time
     still tells where the object is), and it stays sensible when an answer is near the
     opposite side. The spread is held at 1° at least, the answer's resolution. A spread
     σ carries as much uncertainty as a flat spread of width √(2πe) σ, about 4.13 σ (the
     entropy of a normal distribution, Shannon, 1948), so the effective error is that width, and
     bits = log2(360 ÷ effective error), at 0 at least. */
  circSd(errs) {
    const n = errs.length; if (!n) return null;
    let s = 0, c = 0; for (const e of errs) { const r = e * Math.PI / 180; s += Math.sin(r); c += Math.cos(r); }
    const R = Math.min(1, Math.hypot(s, c) / n);
    return R <= 0 ? Infinity : Math.sqrt(-2 * Math.log(R)) * 180 / Math.PI;
  },
  EFF: Math.sqrt(2 * Math.PI * Math.E),
  pointBits(errs, range = 360) {
    const sd = this.circSd(errs); if (sd == null) return null;
    const eff = this.EFF * Math.max(1, sd);
    return { sd, eff, bits: Math.max(0, log2(range / eff)), max: log2(range / this.EFF) };
  },
  /* Change detection: bits per decision from d′, as the capacity (Shannon, 1948) of a
     binary symmetric channel whose error rate is that of an unbiased observer with this d′:
     C = 1 − h(Φ(−d′ / 2)), with h the binary entropy. 0 at d′ = 0, toward 1 as d′ grows.
     It reads the sensitivity only, so a habit of saying "changed" does not change it. */
  dprimeBits(d) { return 1 - hBin(phiOf(-Math.max(0, d) / 2)); },
  // Two choices, left or right: the binary symmetric channel at the share answered right.
  twoChoiceBits(pc) { return 1 - hBin(pc); },
  // Criterion c = −(z(H) + z(F)) / 2: 0 is unbiased, above 0 a leaning to "nothing changed".
  criterion(H, F) { return -(zOf(H) + zOf(F)) / 2; }
};
/* Percentile bootstrap (Efron, 1979): resample the trials with replacement B times, with a fixed seed so
   the interval on screen does not change between redraws, and take the 2.5th and 97.5th
   percentiles of the statistic. stat gets an array of trials and returns a number or null. */
export function bootstrap(rows, stat, B = 1000, seed = 20241219) {
  const rnd = seededRng(seed), n = rows.length, vals = [];
  if (!n) return null;
  for (let b = 0; b < B; b++) {
    const s = new Array(n); for (let i = 0; i < n; i++) s[i] = rows[Math.floor(rnd() * n)];
    const v = stat(s); if (v != null && Number.isFinite(v)) vals.push(v);
  }
  if (vals.length < B / 2) return null;
  vals.sort((a, b) => a - b);
  const q = p => vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
  return { lo: q(0.025), hi: q(0.975), n: vals.length };
}
/* Learning curve: an exponential approach to an asymptote (the exponential law of practice of
   Heathcote, Brown and Mewhort, 2000), y = c + a·exp(−(s − s1) / τ), by
   least squares: for each τ on a log grid, c and a are a straight-line fit, and the τ with the
   least squared error wins. Returns the start (c + a), the asymptote c, τ in sessions and R². */
export function fitExp(pts) {
  const n = pts.length; if (n < 4) return null;
  const s1 = pts[0][0], my = pts.reduce((a, p) => a + p[1], 0) / n;
  const sst = pts.reduce((a, p) => a + (p[1] - my) ** 2, 0);
  let best = null;
  for (let k = 0; k <= 240; k++) {
    const tau = 0.25 * Math.pow(400, k / 240);
    const xs = pts.map(p => Math.exp(-(p[0] - s1) / tau)), mx = xs.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (pts[i][1] - my); sxx += (xs[i] - mx) ** 2; }
    if (sxx < 1e-12) continue;
    const a = sxy / sxx, c = my - a * mx;
    let sse = 0; for (let i = 0; i < n; i++) sse += (pts[i][1] - c - a * xs[i]) ** 2;
    if (!best || sse < best.sse) best = { a, c, tau, sse };
  }
  if (!best) return null;
  return { start: best.c + best.a, asym: best.c, tau: best.tau, r2: sst > 0 ? 1 - best.sse / sst : 0, n };
}
