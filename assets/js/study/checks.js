/* Listening checks: the antiphase headphone check, the stereo check and the saved
   comfortable level, each dated and kept with the profile. */

import { Engine, gentleOn, setVol, volUsed } from '../engine.js';
import { Profiles } from '../profiles.js';
import { $ } from '../util.js';
import { Design, seededRng } from './design.js';
import { Study } from './tasks.js';
import { Announce, note, setMsg } from '../ui/announce.js';

/* The headphone check follows Woods, Siegel, Traer and McDermott (2017): six trials, each
   three 200 Hz tones of 1 second with 100 ms ramps and 500 ms between them. One tone is 6 dB
   quieter; of the two louder ones, one has the right channel's wave inverted (antiphase).
   Over headphones the antiphase tone is as loud as the other; over loudspeakers the two
   channels partly cancel in the air, so it can sound quietest. Pass: 5 or 6 of 6 right
   (guessing passes about 1.8% of the time). No feedback is given during it. The stereo
   check plays one tone in one ear, four times (twice each side, in a shuffled order). */
export const Checks = {
  F: 200, DUR: 1, RAMP: 0.1, GAP: 0.5, QUIET_DB: -6, BASE: 0.3, HP_N: 6, HP_PASS: 5, busy: false, st: null, ctx: null, own: false, timer: 0,
  // One tone as left and right samples: 'ref' in phase, 'anti' with the right channel inverted,
  // 'quiet' in phase and 6 dB lower. amp is the reference peak.
  tone(sr, kind, amp) {
    const n = Math.round(this.DUR * sr), r = Math.round(this.RAMP * sr), L = new Float32Array(n), R = new Float32Array(n);
    const g = amp * (kind === 'quiet' ? Math.pow(10, this.QUIET_DB / 20) : 1), w = 2 * Math.PI * this.F / sr;
    for (let i = 0; i < n; i++) {
      const env = i < r ? 0.5 - 0.5 * Math.cos(Math.PI * i / r) : i >= n - r ? 0.5 - 0.5 * Math.cos(Math.PI * (n - 1 - i) / r) : 1;
      const v = g * env * Math.sin(w * i); L[i] = v; R[i] = kind === 'anti' ? -v : v;
    }
    return { L, R };
  },
  // A stereo tone in one ear (side −1 left, +1 right) for the stereo check, 660 Hz.
  sideTone(sr, side, amp) {
    const n = Math.round(0.5 * sr), r = Math.round(0.02 * sr), L = new Float32Array(n), R = new Float32Array(n), w = 2 * Math.PI * 660 / sr;
    for (let i = 0; i < n; i++) {
      const env = i < r ? i / r : i >= n - r ? (n - 1 - i) / r : 1, v = amp * env * Math.sin(w * i);
      if (side < 0) L[i] = v; else R[i] = v;
    }
    return { L, R };
  },
  /* The six trials: the quiet tone comes first, second and third twice each, in a shuffled
     order, and the other two places hold the in-phase and antiphase tones in a random order. */
  hpPlan(rnd) {
    return Design.shuffle([0, 0, 1, 1, 2, 2], rnd).map(q => {
      const rest = rnd() < 0.5 ? ['ref', 'anti'] : ['anti', 'ref'], order = [];
      for (let i = 0, j = 0; i < 3; i++) order.push(i === q ? 'quiet' : rest[j++]);
      return { order, answer: q + 1 };
    });
  },
  stereoPlan(rnd) { return Design.shuffle([-1, -1, 1, 1], rnd).map(side => ({ side, answer: side < 0 ? 1 : 2 })); },
  // Correct answers and the verdict.
  score(plan, answers) { const correct = plan.filter((t, i) => answers[i] === t.answer).length; return { correct, of: plan.length, passed: plan.length === this.HP_N ? correct >= this.HP_PASS : correct === plan.length }; },
  saved() { const c = Profiles.cur.listenChecks; return c && typeof c === 'object' ? c : {}; },
  save(part, v) { const c = { ...this.saved(), [part]: v }; Profiles.cur.listenChecks = c; Profiles.saveCur(); },
  async context() {
    if (Engine.running && Engine.ctx) { this.own = false; this.ctx = Engine.ctx; }
    else { const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC(); this.own = true; }
    await this.ctx.resume();
    return this.ctx;
  },
  play(parts) {
    const ctx = this.ctx, sr = ctx.sampleRate, gap = Math.round(this.GAP * sr);
    const len = parts.reduce((a, p) => a + p.L.length, 0) + gap * (parts.length - 1);
    const buf = ctx.createBuffer(2, len, sr), L = buf.getChannelData(0), R = buf.getChannelData(1);
    let at = 0; for (const p of parts) { L.set(p.L, at); R.set(p.R, at); at += p.L.length + gap; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(ctx.currentTime + 0.05);
    return (len / sr + 0.1) * 1000;
  },
  async start(kind) {
    if (Study.running) { note('ckMsg', 'Run the listening checks between study blocks, not during one.', 'checks'); return; }
    if (this.busy) return;
    try { await this.context(); } catch (e) { note('ckMsg', 'The check could not start: audio could not start in this browser.', 'checks'); return; }
    const rnd = seededRng(Design.newSeed());
    this.st = { kind, i: 0, plan: kind === 'hp' ? this.hpPlan(rnd) : this.stereoPlan(rnd), answers: [] };
    this.busy = true; setVol();
    const three = kind === 'hp';
    $('ckLegend').textContent = three ? 'Which tone was the quietest? Keys 1 to 3.' : 'Which ear was the tone in? Key 1 for left, 2 for right.';
    $('ck1').textContent = three ? '1: The first' : '1: Left ear'; $('ck2').textContent = three ? '2: The second' : '2: Right ear'; $('ck3').hidden = !three;
    note('ckMsg', three ? 'Headphone check: 6 questions. Each plays three low tones; then choose the quietest. Answers are not marked until the end.'
      : 'Stereo check: 4 questions. Each plays one short tone; then say which ear it was in.', 'checks');
    $('checksH').focus();
    this.timer = setTimeout(() => this.trial(), 1800);
  },
  trial() {
    const s = this.st; if (!s) return;
    const amp = this.BASE * volUsed() / 100, sr = this.ctx.sampleRate, t = s.plan[s.i];
    const parts = s.kind === 'hp' ? t.order.map(k => this.tone(sr, k, amp)) : [this.sideTone(sr, t.side, amp)];
    $('ckAnswer').hidden = true; s.phase = 'play';
    const ms = this.play(parts);
    setMsg('ckMsg', `Question ${s.i + 1} of ${s.plan.length}: listen.`);
    this.timer = setTimeout(() => {
      s.phase = 'answer'; $('ckAnswer').hidden = false;
      for (const b of $('ckAnswer').querySelectorAll('button')) b.disabled = false;
      $('ck1').focus();
      Announce.say(`Question ${s.i + 1} of ${s.plan.length}. ${$('ckLegend').textContent}`, 'checks', true);
    }, ms);
  },
  answer(n) {
    const s = this.st; if (!s || s.phase !== 'answer') return false;
    if (n < 1 || n > (s.kind === 'hp' ? 3 : 2)) return false;
    s.answers.push(n); s.i++; s.phase = 'wait';
    for (const b of $('ckAnswer').querySelectorAll('button')) b.disabled = true;
    if (s.i < s.plan.length) { this.timer = setTimeout(() => this.trial(), 700); return true; }
    this.finish();
    return true;
  },
  numberKey(n) { return !!this.st && this.st.phase === 'answer' && this.answer(n); },
  finish() {
    const s = this.st, r = this.score(s.plan, s.answers), time = new Date().toISOString();
    this.stop();
    if (s.kind === 'hp') {
      this.save('hp', { time, correct: r.correct, of: r.of, passed: r.passed });
      note('ckMsg', r.passed ? `Headphone check passed: ${r.correct} of ${r.of} right. Saved with today's date.`
        : `Headphone check not passed: ${r.correct} of ${r.of} right; 5 are needed. This often means loudspeakers, or headphones worn with one side off. Saved with today's date; try again with headphones on both ears.`, 'checks');
    } else {
      this.save('stereo', { time, correct: r.correct, of: r.of, passed: r.passed });
      note('ckMsg', r.passed ? 'Stereo check passed: all 4 right, so left is left and right is right.'
        : `Stereo check not passed: ${r.correct} of 4 right. Check that the headphones are not on the wrong way round, and that mono audio is off in the device's accessibility settings.`, 'checks');
    }
    $('checksH').focus();
  },
  stop() {
    clearTimeout(this.timer); this.timer = 0;
    if (this.own && this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null; this.own = false; this.st = null; this.busy = false; setVol();
    $('ckAnswer').hidden = true;
  },
  // The level sample: two seconds of tones across the lab's usual pitch range, at the scan's loudness scale.
  async levelSample() {
    if (this.busy || Study.running) return;
    try { await this.context(); } catch (e) { note('ckMsg', 'The sample could not play: audio could not start in this browser.', 'checks'); return; }
    this.busy = true; setVol();
    const sr = this.ctx.sampleRate, amp = this.BASE * volUsed() / 100, parts = [];
    for (const f of [500, 1000, 2000, 4000]) {
      const n = Math.round(0.4 * sr), r = Math.round(0.02 * sr), L = new Float32Array(n), w = 2 * Math.PI * f / sr;
      for (let i = 0; i < n; i++) L[i] = amp * (i < r ? i / r : i >= n - r ? (n - 1 - i) / r : 1) * Math.sin(w * i);
      parts.push({ L, R: L });
    }
    const keep = this.GAP; this.GAP = 0.1; const ms = this.play(parts); this.GAP = keep;
    note('ckMsg', `Level sample playing at ${volUsed()} percent volume. It should be comfortable and clear, never loud. Change the volume under Sound and image or on your device, play it again, then save.`, 'checks');
    this.timer = setTimeout(() => this.stop(), ms);
  },
  saveLevel() {
    this.save('level', { time: new Date().toISOString(), vol: volUsed(), gentle: gentleOn() });
    note('ckMsg', `Saved ${volUsed()} percent as your comfortable level, with today's date. Each study trial records the volume it used beside it.`, 'checks');
  },
  // Words for the panel and Describe now: the saved results, dated.
  words() {
    const c = this.saved(), day = t => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }), out = [];
    if (c.hp) out.push(`Headphone check ${c.hp.passed ? 'passed' : 'not passed'}, ${c.hp.correct} of ${c.hp.of}, on ${day(c.hp.time)}.`);
    if (c.stereo) out.push(`Stereo check ${c.stereo.passed ? 'passed' : 'not passed'} on ${day(c.stereo.time)}.`);
    if (c.level) out.push(`Comfortable level ${c.level.vol} percent, saved on ${day(c.level.time)}.`);
    return out.length ? out.join(' ') : 'No check run yet in this profile.';
  },
  render() { if (!this.busy) setMsg('ckMsg', this.words()); }
};
