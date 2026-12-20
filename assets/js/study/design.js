/* The seeded trial order and balanced designs: a seeded generator, permuted blocks with a
   longest-run limit, the balanced Latin square and the session schedule. Pure functions. */

/* A small seeded generator (mulberry32): the same seed always gives the same numbers, so a
   block's targets, starting directions and draws can be rebuilt from the seed in its log. */
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Seeds, shuffles, balanced draws and counterbalanced schedules.
export const Design = {
  // A fresh seed from 1 to 2^31 − 1, from the browser's random source where there is one.
  newSeed() {
    try { const u = new Uint32Array(1); crypto.getRandomValues(u); return (u[0] % 2147483646) + 1; } catch (e) { return 1 + Math.floor(Math.random() * 2147483646); }
  },
  // A typed seed: a whole number from 1 to 2^31 − 1, or null when the box holds anything else.
  parseSeed(text) { const t = String(text || '').trim(); if (!/^\d{1,10}$/.test(t)) return null; const n = Number(t); return n >= 1 && n <= 2147483647 ? n : null; },
  shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  // The longest run of equal neighbours, compared by key.
  longestRun(seq, key = x => x) { let best = 0, run = 0; for (let i = 0; i < seq.length; i++) { run = i && key(seq[i]) === key(seq[i - 1]) ? run + 1 : 1; best = Math.max(best, run); } return best; },
  /* n items in permuted blocks: each block is every value once, shuffled, so every value comes
     equally often (within one, when n is not a multiple of the block) and the order is still
     unpredictable. A block is reshuffled when it would make a run longer than maxRun (by key)
     where it joins the last one. */
  balanced(values, n, rnd, maxRun = 1, key = x => x) {
    const out = [];
    while (out.length < n) {
      let blk = null;
      for (let tries = 0; tries < 200; tries++) {
        const b = this.shuffle(values.slice(), rnd), joined = out.slice(-maxRun).concat(b);
        if (this.longestRun(joined, key) <= maxRun || tries === 199) { blk = b; break; }
      }
      out.push(...blk);
    }
    return out.slice(0, n);
  },
  /* A balanced Latin square for n conditions (Williams, 1949): every condition comes once in each
     position, and each follows every other once (n even) or, with the mirrored rows, twice
     over 2n rows (n odd). Rows are lists of indices. */
  williams(n) {
    // The usual order 0, 1, n−1, 2, n−2 … : start at 0, then alternate up and down.
    const base = [0]; for (let k = 1, up = 1, dn = n - 1; base.length < n; k++) base.push(k % 2 ? up++ : dn--);
    const rows = []; for (let r = 0; r < n; r++) rows.push(base.map(c => (c + r) % n));
    if (n % 2) for (let r = 0; r < n; r++) rows.push(rows[r].slice().reverse());
    return rows;
  },
  /* The plan for a list of conditions over some sessions: ABBA and BAAB in turn for two,
     else one row of the balanced Latin square per session, in turn. */
  schedule(conds, sessions) {
    const n = conds.length, rows = [];
    if (n === 2) for (let s = 0; s < sessions; s++) rows.push((s % 2 ? [1, 0, 0, 1] : [0, 1, 1, 0]).map(i => conds[i]));
    else { const sq = this.williams(n); for (let s = 0; s < sessions; s++) rows.push(sq[s % sq.length].map(i => conds[i])); }
    return { design: n === 2 ? 'ABBA' : 'balanced Latin square', rows };
  }
};
