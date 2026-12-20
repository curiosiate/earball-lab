/* The threshold task's adaptive 1-up/2-down staircase and the Weibull psychometric fit.
   Pure functions. */

/* 1-up/2-down staircase (Levitt, 1971, J. Acoust. Soc. Am. 49, 467-477): two right answers in a row make the next offset
   smaller, one wrong answer makes it bigger, so the offset settles where two right in a row
   is as likely as not, about 70.7% right. Steps are multiplicative: × 1.5 until the second
   reversal, then × 1.2. */
export const Stair = {
  START: 12, MIN: 0.25, MAX: 16, BIG: 1.5, SMALL: 1.2,
  create(start = this.START) { return { level: start, streak: 0, dir: 0, reversals: [], n: 0 }; },
  // Updates the state after an answer at s.level; returns the state.
  update(s, correct) {
    s.n++;
    let move = 0;
    if (correct) { s.streak++; if (s.streak >= 2) { move = -1; s.streak = 0; } } else { move = 1; s.streak = 0; }
    if (move) {
      if (s.dir && move !== s.dir) s.reversals.push(s.level);
      s.dir = move;
      const f = s.reversals.length < 2 ? this.BIG : this.SMALL;
      s.level = Math.min(this.MAX, Math.max(this.MIN, move < 0 ? s.level / f : s.level * f));
    }
    return s;
  },
  // Replays a list of [level, correct] answers in order and gives the state.
  replay(trials) { const s = this.create(trials.length ? trials[0][0] : this.START); for (const [, ok] of trials) this.update(s, ok); return s; },
  /* A two-choice Weibull psychometric function (Weibull, 1951), with a lapse rate and a
     maximum-likelihood fit as in Wichmann and Hill (2001): P(right) = 0.5 + (0.5 − λ)(1 − exp(−(x/α)^β)),
     with the lapse rate λ held at 0.02. α is the offset answered right about 80% of the time,
     β the slope. Fitted by maximum likelihood on a grid of α (0.1° to 40°) and β (0.5 to 8). */
  LAPSE: 0.02,
  p(x, a, b, lam = this.LAPSE) { return 0.5 + (0.5 - lam) * (1 - Math.exp(-Math.pow(x / a, b))); },
  fit(trials, coarse) {
    if (trials.length < 2) return null;
    const NA = coarse ? 60 : 240, NB = coarse ? 16 : 48;
    let best = null;
    for (let i = 0; i < NA; i++) {
      const a = 0.1 * Math.pow(400, i / (NA - 1));
      for (let j = 0; j < NB; j++) {
        const b = 0.5 * Math.pow(16, j / (NB - 1));
        let ll = 0;
        for (const [x, ok] of trials) { const q = this.p(x, a, b); ll += Math.log(ok ? q : 1 - q); }
        if (!best || ll > best.ll) best = { a, b, ll };
      }
    }
    // The offset answered right 75% of the time, from the fitted curve.
    const x75 = best.a * Math.pow(-Math.log(1 - 0.25 / (0.5 - this.LAPSE)), 1 / best.b);
    return { alpha: best.a, beta: best.b, x75, ll: best.ll, n: trials.length };
  }
};
