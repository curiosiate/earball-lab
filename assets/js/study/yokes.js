/* Yoked replays, for an active-against-passive comparison at identical motion after Held
   and Hein (1963): each active block's own turning, trial by trial, kept so a passive block
   can replay it with the same seed. */

import { Profiles } from '../profiles.js';
import { StudyLog } from './log.js';
import { TASK_NAMES } from './names.js';

/* When an active block ends, each trial's turning is kept: [milliseconds since the trial
   began, heading change in hundredths of a degree], with the block's seed. A passive block
   that replays it rebuilds the same trial list from that seed (the same targets and starting
   directions, in the same order) and moves the view along the path turned in each trial, so
   active and passive differ only in who did the turning. The last 30 blocks are kept. */
export const Yokes = {
  MAX: 30, GAP_MS: 50, MAX_SAMPLES: 3000,
  valid(y) {
    return !!y && typeof y.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(y.id) && !!TASK_NAMES[y.task] && Number.isInteger(y.seed) && y.seed >= 1 &&
      Number.isInteger(y.n) && y.n >= 1 && y.n <= 100 && Array.isArray(y.trials);
  },
  // A readable yoke from a profile file, with only its known fields; null when it cannot be read.
  clean(y0) {
    if (!Yokes.valid(y0)) return null;
    const int = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
    const trials = y0.trials.filter(t => t && Number.isInteger(t.trial) && Array.isArray(t.samples) && t.samples.length >= 2 &&
      t.samples.length <= Yokes.MAX_SAMPLES && t.samples.every(s => Array.isArray(s) && s.length === 2 && Number.isFinite(s[0]) && Number.isFinite(s[1])))
      .map(t => ({ trial: t.trial, practice: t.practice === true, samples: t.samples.map(s => [Math.round(s[0]), Math.round(s[1])]) }));
    return { id: y0.id, created: String(y0.created || ''), session: int(y0.session, 1, 1e6, 1), block: int(y0.block, 1, 1e6, 1), task: y0.task,
      seed: y0.seed, n: y0.n, practice: int(y0.practice, 0, 10, 0), k: int(y0.k, 1, 20, 4), mode_choice: String(y0.mode_choice || ''), trials };
  },
  load() { return Profiles.getBig('yokes').filter(y => this.valid(y)); },
  get(id) { return this.load().find(y => y.id === id) || null; },
  add(y) { const a = this.load(); a.push(y); return Profiles.setBig('yokes', a.slice(-this.MAX)); },
  label(y) { return `active block ${y.block} of session ${y.session}, ${TASK_NAMES[y.task]}, ${y.n} trial${y.n === 1 ? '' : 's'}`; },
  // The yoke ids that a passive block has already replayed, from the study log.
  replayed() { return new Set(StudyLog.load().map(r => r.yoked_from).filter(Boolean)); },
  // The newest active block of this task not yet replayed, else the newest of this task.
  suggest(task) {
    const a = this.load().filter(y => y.task === task), done = this.replayed();
    return a.filter(y => !done.has(y.id)).pop() || a.pop() || null;
  },
  // The trial's path as a recording the drive can replay, or null.
  path(y, practice, n) {
    const t = y && y.trials.find(x => x.practice === practice && x.trial === n);
    if (!t || t.samples.length < 2) return null;
    return { id: y.id + ':' + n, name: this.label(y), samples: t.samples, dur: t.samples[t.samples.length - 1][0] };
  }
};
