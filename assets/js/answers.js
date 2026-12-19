/* About you: the optional, dated answers, their history, and the answers as they were on
   a given date. */

import { Journal } from './journal.js';
import { Profiles } from './profiles.js';
import { QForm } from './questionnaire-ui.js';
import { Q_BAD_LONG, Q_ID, Q_LIMITS, Q_VALUE, Q_VERSION, qIdOk, qKey, Questions } from './questionnaire.js';
import { $, cap1, isObj } from './util.js';
import { note } from './ui/announce.js';

/* Every answer is optional. Saving keeps a dated entry for each answer that changed,
   { time, q, value, pns, qid, qver }: q the question id, value the answer (a code, a list of
   codes, a number or text; null when not answered or when pns, "prefer not to say", is true),
   and qid, qver the questionnaire id and version it was asked in. The history shows how
   answers changed, and a trial is read against the answers as they were on its date. */
export const Answers = {
  load() { return Profiles.getBig('answers'); },
  store(a) { Profiles.setBig('answers', a.sort((x, y) => Date.parse(x.time) - Date.parse(y.time))); },
  // A value of the plain shapes an answer may have, without knowing its question.
  plainValue(v) {
    if (v == null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v === 'string') return v.length <= Q_LIMITS.longtext && !Q_BAD_LONG.test(v) ? v : undefined;
    if (Array.isArray(v)) return v.length <= Q_LIMITS.options && v.every(x => typeof x === 'string' && Q_VALUE.test(x)) ? v.slice() : undefined;
    return undefined;
  },
  // An imported entry, or null when it cannot be read.
  clean(e) {
    if (!isObj(e) || isNaN(Date.parse(e.time)) || !qIdOk(e.q)) return null;
    const v = Answers.plainValue(e.value); if (v === undefined) return null;
    const qid = typeof e.qid === 'string' && Q_ID.test(e.qid) ? e.qid : null, qver = typeof e.qver === 'string' && Q_VERSION.test(e.qver) ? e.qver : null;
    return { time: new Date(e.time).toISOString(), q: e.q, value: e.pns === true ? null : v, pns: e.pns === true, qid, qver };
  },
  key: e => `${e.time}|${e.q}|${e.pns ? 'pns' : JSON.stringify(e.value)}`,
  // Every answer as it was at the given time (null: now): the latest entry at or before it.
  at(time, hist = this.load()) {
    const lim = time == null ? Infinity : Date.parse(time), out = new Map(), when = new Map();
    for (const e of hist) { const w = Date.parse(e.time); if (w <= lim && w >= (when.has(e.q) ? when.get(e.q) : -Infinity)) { out.set(e.q, e); when.set(e.q, w); } }
    return out;
  },
  // Question ids with any answer on record, in the order first answered.
  answeredIds(hist = this.load()) { const s = new Set(); for (const e of hist) s.add(e.q); return [...s]; },
  matches(a, want) {
    if (want === 'unanswered') return !a || (a.value == null && !a.pns);
    if (want === 'pns') return !!a && a.pns;
    return !!a && a.value != null && (Array.isArray(a.value) ? a.value.includes(want) : String(a.value) === want);
  },
  save() {
    const c = Questions.active(); if (!c) return;
    const { values, errors } = QForm.read('qp', c.of('profile'));
    if (errors.length) { QForm.showErrors('qp', errors, 'trMsg'); return; }
    const cur = this.at(null), time = new Date().toISOString(), a = this.load();
    let n = 0;
    for (const [id, nv] of values) {
      const old = cur.get(id), was = old ? { value: old.value, pns: old.pns } : { value: null, pns: false };
      if (JSON.stringify(was) !== JSON.stringify(nv)) { a.push({ time, q: id, value: nv.value, pns: nv.pns, qid: c.quest.id, qver: c.quest.version }); n++; }
    }
    if (n) { this.store(a); Questions.remember(c.quest); Journal.followProfile(); }
    this.render();
    note('trMsg', n ? `Saved ${n} changed answer${n === 1 ? '' : 's'}, dated ${new Date(time).toLocaleString()}. Earlier answers stay in the history.`
      : 'Nothing changed, so nothing new was saved.', 'traits');
  },
  clearAll() {
    const n = this.load().length;
    if (!n) { note('trMsg', 'There are no answers to delete.', 'traits'); return; }
    if (!confirm(`Delete all ${n} dated answers about you in the profile "${Profiles.active().name}"? The study log keeps its trials, but its downloads will no longer show these answers. This cannot be undone.`)) return;
    this.store([]); this.render();
    note('trMsg', 'All answers about you and their history were deleted.', 'traits');
    $('trSave').focus();
  },
  render() {
    const c = Questions.active();
    if (c) QForm.fill('qp', c.of('profile'), this.at(null));
    const a = this.load(), tb = $('trRows'); tb.textContent = '';
    $('trCount').textContent = a.length ? `(${a.length})` : '';
    const titles = new Map(Questions.library().map(x => [qKey(x), `${x.title}, version ${x.version}`]));
    for (const e of a.slice().reverse()) {
      const f = Questions.find(e.q), tr = document.createElement('tr');
      const qName = cap1(Questions.name(e.q)) + (f && f.current ? '' : ' (not in the current questions)');
      const asked = e.qid ? titles.get(`${e.qid}@${e.qver}`) || `${e.qid}, version ${e.qver}` : '–';
      for (const text of [Journal.when(e.time), qName, cap1(Questions.words(e.q, e)), asked]) {
        const td = document.createElement('td'); td.textContent = text; tr.append(td);
      }
      tb.append(tr);
    }
    if (!a.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 4; td.textContent = 'No answers saved.'; tr.append(td); tb.append(tr); }
  }
};
