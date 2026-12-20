/* The experience journal: dated notes with the journal questions and the context they
   were written in; edited, deleted and downloaded as CSV or JSON. */

import { Answers } from './answers.js';
import { History } from './blind.js';
import { gentleOn, volUsed } from './engine.js';
import { FILE_PREFIX, Profiles, profileSlug, Settings } from './profiles.js';
import { QForm } from './questionnaire-ui.js';
import { qIdOk, Questions } from './questionnaire.js';
import { selfMotion, SELF_MOTION_NAMES } from './motion.js';
import { MODE_NAMES, modeHidden, Scanner, splitHidden } from './scanner.js';
import { cropLog, Source, SOURCE_NAMES } from './source.js';
import { $, cap1, csvCell, isObj, saveFile } from './util.js';
import { Progress } from './study/progress.js';
import { Study } from './study/tasks.js';
import { Announce, note } from './ui/announce.js';

/* Dated notes of what it felt like: the text, the answers to the journal questions of the
   questionnaire in use, and the context the note was written in: the scan mode (or "hidden" in
   a blind trial or block), split, gentle sound, the fallback, a settings summary, the page
   session, and the study session and block when there is one. answers maps a question id to
   { value, pns, qid, qver, time }: the questionnaire it was asked in and when it was given.
   Kept in the profile; exported with it, and as CSV or JSON. */
export const Journal = {
  editing: null, written: 0,
  load() { return Profiles.getBig('journal'); },
  store(a) { Profiles.setBig('journal', a); },
  clean(e) {
    if (!isObj(e) || typeof e.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(e.id) || isNaN(Date.parse(e.time))) return null;
    const out = { id: e.id, time: new Date(e.time).toISOString(), edited: e.edited && !isNaN(Date.parse(e.edited)) ? new Date(e.edited).toISOString() : null,
      text: typeof e.text === 'string' ? e.text.slice(0, 2000) : '', answers: {} };
    if (isObj(e.answers)) for (const [k, a] of Object.entries(e.answers)) {
      if (!qIdOk(k) || !isObj(a)) continue;
      const c = Answers.clean({ time: a.time || out.time, q: k, value: a.value, pns: a.pns, qid: a.qid, qver: a.qver });
      if (c) out.answers[k] = { value: c.value, pns: c.pns, qid: c.qid, qver: c.qver, time: c.time };
    }
    out.mode = MODE_NAMES[e.mode] || e.mode === 'hidden' ? e.mode : null;
    for (const k of ['split', 'gentle', 'fallback']) out[k] = e[k] === true;
    out.settings = typeof e.settings === 'string' ? e.settings.slice(0, 300) : '';
    out.session = typeof e.session === 'string' ? e.session.slice(0, 40) : '';
    for (const k of ['studySession', 'block']) { const n = Number(e[k]); out[k] = e[k] != null && Number.isInteger(n) && n >= 1 ? n : null; }
    return out;
  },
  // Where and how a note was written.
  context() {
    const p = Scanner.p || Scanner.push(), hidden = modeHidden();
    const split = !!p.split && !splitHidden();
    const settings = `${hidden ? 'mode hidden' : MODE_NAMES[p.mode]}, split ${splitHidden() ? 'hidden' : split ? 'on, ' + p.spat : 'off'}, ${(+p.T).toFixed(2)} s scan, ${p.cols} by ${p.rows}, ${Settings.num('width')}% field, ${SOURCE_NAMES[Source.kind]}${Source.kind !== 'scene' ? ', self-motion ' + SELF_MOTION_NAMES[selfMotion()] + (cropLog() ? ', crop ' + cropLog() : '') : ''}, volume ${Math.round(volUsed())}%${gentleOn() ? ', gentle sound' : ''}${p.ml ? ', motion layer' + (p.ml.only ? ' only' : '') : ''}${p.fovea ? ', foveated ' + Scanner.foveaName() : ''}${Scanner.edgesOn() ? ', edges' : ''}`;
    const offer = Study.running ? { session: Study.session, block: Study.block } : Study.offer;
    return { mode: hidden ? 'hidden' : p.mode, split, gentle: gentleOn(), fallback: Study.running ? Study.fallback : false, settings,
      session: History.session, studySession: offer ? offer.session : Study.session || null, block: offer ? offer.block : null };
  },
  questions() { const c = Questions.active(); return c ? c.of('journal') : []; },
  // A new note's answers where a question says defaultFrom: the profile's answer now.
  defaults(list) {
    const cur = Answers.at(null), out = new Map();
    for (const q of list) {
      if (!q.defaultFrom) continue;
      const a = cur.get(q.defaultFrom); if (!a || a.pns || a.value == null) continue;
      const v = Questions.normValue(q, a.value);
      if (v != null) out.set(q.id, { value: v, pns: false });
    }
    return out;
  },
  setForm(e) {
    $('jText').value = e ? e.text : '';
    const list = this.questions(), answers = new Map();
    QForm.defaults.qj = new Map();
    if (e) { for (const q of list) if (e.answers[q.id]) answers.set(q.id, e.answers[q.id]); }
    else for (const [id, a] of this.defaults(list)) { answers.set(id, a); QForm.defaults.qj.set(id, JSON.stringify(a.value)); }
    QForm.fill('qj', list, answers);
  },
  /* After the answers about you change: a new note's filled-in answers follow them, where the
     person has not changed that answer on the note (it is empty or still the old default). */
  followProfile() {
    if (this.editing) return;
    const list = this.questions(), next = this.defaults(list), vals = QForm.read('qj', list).values;
    for (const q of list) {
      if (!q.defaultFrom) continue;
      const now = vals.get(q.id), was = QForm.defaults.qj.get(q.id);
      const untouched = !now || (!now.pns && (now.value == null || JSON.stringify(now.value) === was));
      if (!untouched) continue;
      const a = next.get(q.id);
      QForm.fill('qj', [q], new Map(a ? [[q.id, a]] : []));
      if (a) QForm.defaults.qj.set(q.id, JSON.stringify(a.value)); else QForm.defaults.qj.delete(q.id);
    }
    QForm.showIf('qj', list, false);
  },
  save() {
    const c = Questions.active(), list = this.questions();
    const { values, errors } = QForm.read('qj', list);
    const text = $('jText').value.trim().slice(0, 2000);
    if (errors.length) { QForm.showErrors('qj', errors, 'jMsg'); return; }
    QForm.clearErrors('qj', list);
    // Answers only, besides the ones filled in from the profile and left as they were.
    const given = [...values].filter(([id, a]) => a.pns || a.value != null);
    const own = given.filter(([id, a]) => a.pns || QForm.defaults.qj.get(id) !== JSON.stringify(a.value));
    if (!this.editing && !text && !own.length) { note('jMsg', 'Write something or answer a question first; an empty note is not saved.', 'journal'); $('jText').focus(); return; }
    const now = new Date().toISOString();
    const stamp = a => ({ value: a.value, pns: a.pns, qid: c ? c.quest.id : null, qver: c ? c.quest.version : null, time: now });
    const a = this.load();
    let msg;
    if (this.editing) {
      const e = a.find(x => x.id === this.editing);
      if (!e) { this.cancel(); note('jMsg', 'That note no longer exists, so nothing was changed.', 'journal'); return; }
      // Answers to questions not in this form (removed, or hidden by showIf) stay as they were;
      // an unchanged answer keeps the questionnaire and time it was given in.
      const next = {};
      for (const [k, old] of Object.entries(e.answers || {})) if (!list.some(q => q.id === k) || !values.has(k)) next[k] = old;
      for (const [id, v] of given) { const old = e.answers && e.answers[id]; next[id] = old && old.pns === v.pns && JSON.stringify(old.value) === JSON.stringify(v.value) ? old : stamp(v); }
      e.text = text; e.answers = next; e.edited = now;
      msg = `Note of ${this.when(e.time)} updated.`;
      this.editing = null; $('jCancel').hidden = true; $('jSave').textContent = 'Save note';
    } else {
      const answers = {}; for (const [id, v] of given) answers[id] = stamp(v);
      const e = { id: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), time: now, edited: null, text, answers, ...this.context() };
      a.push(e); this.written++;
      if (Study.offer && !Study.running) { Study.offer = null; $('stJournalBtn').hidden = true; }
      msg = `Note saved, ${this.when(e.time)}.`;
    }
    if (c && given.length) Questions.remember(c.quest);
    this.store(a); this.setForm(null); this.render(); Progress.render();
    note('jMsg', msg, 'journal');
    $('jText').focus();
  },
  when: iso => new Date(iso).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
  edit(id) {
    const e = this.load().find(x => x.id === id); if (!e) return;
    this.editing = id; this.setForm(e);
    $('jCancel').hidden = false; $('jSave').textContent = 'Save changes';
    $('grpJournal').open = true; $('jText').focus();
    Announce.say(`Editing the note of ${this.when(e.time)}. Save changes or Cancel editing.`, 'journal', true);
  },
  cancel() {
    this.editing = null; this.setForm(null); $('jCancel').hidden = true; $('jSave').textContent = 'Save note';
    note('jMsg', 'Editing cancelled; the note is unchanged.', 'journal'); $('jText').focus();
  },
  remove(id) {
    const a = this.load(), i = a.findIndex(x => x.id === id); if (i < 0) return;
    if (!confirm(`Delete the journal note of ${this.when(a[i].time)}? This cannot be undone.`)) return;
    const gone = a.splice(i, 1)[0]; this.store(a);
    if (this.editing === id) { this.editing = null; this.setForm(null); $('jCancel').hidden = true; $('jSave').textContent = 'Save note'; }
    this.render(); Progress.render();
    note('jMsg', `Note of ${this.when(gone.time)} deleted.`, 'journal');
    // Focus the next note's Edit button, or the list heading when none is left.
    const next = $('jList').querySelector('button[data-act="edit"]');
    (next || $('jListH')).focus();
  },
  // A note's answers in words, in the order of the questions in use, then any others.
  answerWords(e) {
    const ids = Questions.ids('journal', Object.keys(e.answers || {}));
    const r = ids.filter(id => e.answers && e.answers[id]).map(id => {
      const f = Questions.find(id), name = cap1(Questions.name(id)), a = e.answers[id];
      const said = f && f.q.type === 'scale' && !a.pns ? `${name} ${a.value} of ${f.q.max}` : `${name}: ${Questions.words(id, a)}`;
      return said + (f && f.current ? '' : ' (not in the current questions)');
    });
    return r.length ? r.join('; ') : 'No answers';
  },
  render() {
    const a = this.load(), ol = $('jList'); ol.textContent = '';
    $('jCount').textContent = a.length ? `(${a.length})` : '';
    const sorted = a.slice().sort((x, y) => Date.parse(x.time) - Date.parse(y.time));
    if ($('jOrder').value !== 'old') sorted.reverse();
    if (!sorted.length) { const li = document.createElement('li'); li.className = 'small text-body-secondary'; li.textContent = 'No notes yet.'; ol.append(li); }
    for (const e of sorted) {
      const li = document.createElement('li'); li.className = 'journal-entry';
      const hd = document.createElement('h4'); hd.className = 'h6 mb-1'; hd.textContent = this.when(e.time) + (e.edited ? ` (edited ${this.when(e.edited)})` : '');
      const rt = document.createElement('p'); rt.className = 'small mb-1'; rt.textContent = this.answerWords(e) + '.';
      const ctx = document.createElement('p'); ctx.className = 'small text-body-secondary mb-1';
      ctx.textContent = `Written with ${e.settings || 'no settings recorded'}${e.fallback ? ', single-stream fallback used' : ''}${e.studySession ? `; study session ${e.studySession}${e.block ? `, block ${e.block}` : ''}` : ''}.`;
      li.append(hd, rt, ctx);
      if (e.text) { const tx = document.createElement('p'); tx.className = 'journal-text mb-1'; tx.textContent = e.text; li.append(tx); }
      const bar = document.createElement('div'); bar.className = 'd-flex flex-wrap gap-2';
      for (const [act, text] of [['edit', 'Edit'], ['delete', 'Delete']]) {
        const b = document.createElement('button'); b.type = 'button'; b.className = act === 'delete' ? 'btn btn-outline-danger btn-sm' : 'btn btn-outline-secondary btn-sm';
        b.dataset.act = act; b.dataset.id = e.id; b.textContent = text; b.setAttribute('aria-label', `${text} the note of ${this.when(e.time)}`);
        bar.append(b);
      }
      li.append(bar); ol.append(li);
    }
  },
  COLS: ['id', 'time', 'edited', 'session', 'studySession', 'block', 'mode', 'split', 'gentle', 'fallback', 'settings', 'text'],
  HEAD: ['id', 'time', 'edited', 'page_session', 'study_session', 'block', 'mode', 'split', 'gentle', 'single_stream_fallback', 'settings', 'text'],
  /* One column per journal question, q_<id>: the questions in use, then every other question
     answered in any note (the union over the questionnaire versions used). Then the answers
     about you as they were on the note's date, q_<id> for each profile question not already
     a column. */
  csv() {
    const a = this.load(), hist = Answers.load();
    const jIds = Questions.ids('journal', [...new Set(a.flatMap(e => Object.keys(e.answers || {})))]);
    const pIds = Questions.ids('profile', Answers.answeredIds(hist)).filter(id => !jIds.includes(id));
    const head = this.HEAD.concat(jIds.map(id => 'q_' + id), pIds.map(id => 'q_' + id));
    const rows = a.map(e => {
      const at = Answers.at(e.time, hist);
      return this.COLS.map(c => csvCell(e[c])).concat(jIds.map(id => csvCell(Questions.code(e.answers && e.answers[id]))), pIds.map(id => csvCell(Questions.code(at.get(id))))).join(',');
    });
    return [head.join(',')].concat(rows).join('\r\n') + '\r\n';
  },
  download(kind) {
    const a = this.load();
    if (!a.length) { Announce.say('There are no journal notes to download yet.', 'journal', true); return; }
    const c = Questions.active();
    if (kind === 'csv') saveFile(`${FILE_PREFIX}-journal-${profileSlug()}.csv`, this.csv(), 'text/csv');
    else saveFile(`${FILE_PREFIX}-journal-${profileSlug()}.json`, JSON.stringify({ format: `${FILE_PREFIX}-journal`, version: 1, profile: Profiles.active().name, questionnaire: c ? c.quest : null, questionnaires: Questions.library(), journal: a }, null, 1), 'application/json');
    Announce.say(`Downloading ${a.length} journal note${a.length === 1 ? '' : 's'} as a ${kind === 'csv' ? 'CSV' : 'JSON'} file.`, 'journal', true);
  },
  // J: open the journal at a new note, from anywhere.
  open() {
    $('grpJournal').open = true;
    $('jText').focus();
    Announce.say('Journal note. Write what it felt like, answer any of the questions, then Save note. Everything is optional.', 'journal', true);
  }
};
