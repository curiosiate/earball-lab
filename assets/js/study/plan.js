/* The counterbalanced plan: ABBA or a balanced Latin square over sessions, kept with the
   profile, stepping the block settings through the conditions. */

import { Profiles } from '../profiles.js';
import { Recs } from '../recordings.js';
import { MODE_NAMES } from '../scanner.js';
import { $, cap1 } from '../util.js';
import { Design } from './design.js';
import { MOTION_NAMES } from './names.js';
import { Study } from './tasks.js';
import { Yokes } from './yokes.js';
import { note, setMsg } from '../ui/announce.js';
import { setField } from '../ui/settings.js';

/* The plan is kept with the profile: the factor, the conditions, one row per session, and
   how many planned blocks are done. "Set up the next planned block" sets the block's mode or
   motion; a block started that way logs plan_id and plan_step, and finishing it moves on. */
const MOTION_ORDER = ['active', 'replay', 'still', 'const'], MODE_ORDER = ['frame', 'live', 'anchor', 'manual', 'chord'];
// The plan kept with the profile, and the controls that make it, step it and remove it.
export const Plan = {
  pending: null,
  get() { const p = Profiles.cur.studyPlan; return p && Array.isArray(p.rows) ? p : null; },
  valid(p) {
    if (!p || typeof p !== 'object' || !['motion', 'mode'].includes(p.factor) || typeof p.id !== 'string' || !Array.isArray(p.rows)) return false;
    const names = p.factor === 'motion' ? MOTION_NAMES : MODE_NAMES;
    return p.rows.length >= 1 && p.rows.length <= 20 && p.rows.every(r => Array.isArray(r) && r.length >= 2 && r.length <= 10 && r.every(c => !!names[c])) &&
      Number.isInteger(p.step) && p.step >= 0;
  },
  steps(p) { const out = []; p.rows.forEach((r, s) => r.forEach((c, i) => out.push({ session: s + 1, pos: i + 1, cond: c }))); return out; },
  condName(p, c) { return p.factor === 'motion' ? MOTION_NAMES[c] : MODE_NAMES[c]; },
  make() {
    const factor = $('planFactor').value, order = factor === 'motion' ? MOTION_ORDER : MODE_ORDER, pre = factor === 'motion' ? 'planM-' : 'planD-';
    const conds = order.filter(c => $(pre + c).checked);
    if (conds.length < 2) { note('planMsg', 'Tick at least two conditions to compare.', 'plan'); return; }
    if (factor === 'motion' && conds.length > 4) return;
    const sessions = Math.max(1, Math.min(20, Math.round(Number($('planSessions').value)) || 4));
    const sc = Design.schedule(conds, sessions);
    // A passive replay needs an active block before it: the first session starts with an
    // order where active comes before replay.
    if (conds.includes('active') && conds.includes('replay')) {
      const ok = r => r.indexOf('active') < r.indexOf('replay'), k = sc.rows.findIndex(ok);
      if (k > 0) sc.rows.push(...sc.rows.splice(0, k));
    }
    const p = { id: 'plan' + Date.now().toString(36), created: new Date().toISOString(), factor, design: sc.design, rows: sc.rows, step: 0 };
    Profiles.cur.studyPlan = p; Profiles.saveCur(); this.render();
    note('planMsg', `Plan made: ${sc.design}, ${sessions} session${sessions === 1 ? '' : 's'} of ${sc.rows[0].length} blocks. ${this.nextWords(p)}`, 'plan');
  },
  clear() {
    if (!this.get()) return;
    if (!confirm('Remove the counterbalanced plan? The study log keeps the plan steps already run.')) return;
    delete Profiles.cur.studyPlan; Profiles.saveCur(); this.pending = null; this.render();
    note('planMsg', 'Plan removed.', 'plan'); $('planMake').focus();
  },
  nextWords(p) {
    const st = this.steps(p);
    if (p.step >= st.length) return 'Every planned block is done.';
    const x = st[p.step];
    return `Next: block ${p.step + 1} of ${st.length}, session ${x.session} position ${x.pos}: ${this.condName(p, x.cond)}.`;
  },
  // Sets the block's mode or motion to the next planned condition (and, for a replay, the
  // newest active block of this task not yet replayed).
  next() {
    const p = this.get(); if (!p) return;
    if (Study.running) { note('planMsg', 'Finish or stop the block that is running first.', 'plan'); return; }
    const st = this.steps(p);
    if (p.step >= st.length) { note('planMsg', 'Every planned block is done. Make a new plan to go on.', 'plan'); return; }
    const x = st[p.step];
    let extra = '';
    if (p.factor === 'motion') {
      setField($('stMotion'), x.cond);
      if (x.cond === 'replay') {
        const y = Yokes.suggest($('stTask').value);
        if (y) { Recs.render(); $('stRec').value = 'y:' + y.id; extra = ` It replays ${Yokes.label(y)}, trial by trial.`; }
        else extra = ' There is no active block of this task to replay yet, so it uses the chosen recording; run the active block first for a yoked comparison.';
      }
    } else setField($('stMode'), x.cond);
    this.pending = { id: p.id, step: p.step };
    note('planMsg', `Set up planned block ${p.step + 1} of ${st.length}: session ${x.session}, position ${x.pos}, ${this.condName(p, x.cond)}.${extra} Press Start block.`, 'plan');
    $('stStart').focus();
  },
  // A planned block ended with at least one scored trial: move on.
  done(step) {
    const p = this.get(); if (!p || !step || step.id !== p.id || step.step !== p.step) return;
    p.step++; Profiles.saveCur(); this.render();
  },
  render() {
    const p = this.get(), box = $('planTableBox');
    $('planNext').disabled = !p; $('planClear').disabled = !p;
    $('planMotionSet').hidden = $('planFactor').value !== 'motion'; $('planModeSet').hidden = $('planFactor').value !== 'mode';
    if (!p) { box.hidden = true; setMsg('planMsg', 'No plan yet.'); return; }
    box.hidden = false;
    const cols = p.rows[0].length, done = p.step, st = this.steps(p);
    $('planCap').textContent = `The plan (${p.design}): one row per session, the ${p.factor === 'motion' ? 'motion conditions' : 'scan modes'} in the order to run them. Done blocks are marked.`;
    $('planHead').innerHTML = '<tr><th scope="col">Session</th>' + Array.from({ length: cols }, (_, i) => `<th scope="col">Block ${i + 1}</th>`).join('') + '</tr>';
    const tb = $('planRows'); tb.textContent = '';
    let k = 0;
    p.rows.forEach((r, s) => {
      const tr = document.createElement('tr'), th = document.createElement('th'); th.scope = 'row'; th.textContent = String(s + 1); tr.append(th);
      for (const c of r) { const td = document.createElement('td'); td.textContent = cap1(this.condName(p, c)) + (k < done ? ' (done)' : k === done ? ' (next)' : ''); tr.append(td); k++; }
      tb.append(tr);
    });
    setMsg('planMsg', `${p.design}, ${done} of ${st.length} planned blocks done. ${this.nextWords(p)}`);
  }
};
