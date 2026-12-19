/* Profiles and storage: local storage with the cookie and memory fallbacks (Store), the
   notice when something will not outlast the page (StoreNote), the profile index and each
   profile's settings and records (Profiles), profile files (export and import), and the
   controls remembered in the active profile (Settings). The storage keys and the file
   format are described in the README. */

import { Answers } from './answers.js';
import { History } from './blind.js';
import { Journal } from './journal.js';
import { Q_DEFAULT_ID, qIdOk, qKey, Questions } from './questionnaire.js';
import { Recs } from './recordings.js';
import { $, isObj } from './util.js';
import { StudyLog } from './study/log.js';
import { Plan } from './study/plan.js';
import { Yokes } from './study/yokes.js';
import { Announce } from './ui/announce.js';

/* Every access is wrapped in try/catch: storage can be blocked, full, or throw on access.
   kind 'local': everything in localStorage. 'cookie': localStorage is unusable, so small
   items (the profile list and each profile's settings) go into cookies and large ones (the
   blind-trial history, the study log, turn recordings) stay in memory until the page
   closes. 'memory': nothing outlasts the page. A note on the page says which applies. */
export const Store = {
  kind: 'memory', mem: new Map(), full: false, COOKIE_MAX: 3800,
  init() {
    try {
      localStorage.setItem('earball:probe', '1');
      const ok = localStorage.getItem('earball:probe') === '1';
      localStorage.removeItem('earball:probe');
      if (ok) { this.kind = 'local'; return; }
    } catch (e) {}
    try {
      document.cookie = 'earball_probe=1; path=/; SameSite=Lax';
      const ok = /(?:^|; )earball_probe=1(?:;|$)/.test(document.cookie);
      document.cookie = 'earball_probe=; path=/; max-age=0; SameSite=Lax';
      if (ok) { this.kind = 'cookie'; return; }
    } catch (e) {}
    this.kind = 'memory';
  },
  cookieName: key => 'earball_' + key.replace(/[^A-Za-z0-9_-]/g, '_'),
  readCookie(name) {
    try {
      for (const part of document.cookie.split('; ')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
      }
    } catch (e) {}
    return null;
  },
  // big: a large item (history, log, recordings), which never goes into a cookie.
  get(key, big) {
    if (this.mem.has(key)) return this.mem.get(key);
    if (this.kind === 'local') { try { return localStorage.getItem(key); } catch (e) { return null; } }
    if (this.kind === 'cookie' && !big) return this.readCookie(this.cookieName(key));
    return null;
  },
  // Keeps the value: in the browser when it can, otherwise in memory for this page.
  set(key, value, big) {
    if (this.kind === 'local') {
      try { localStorage.setItem(key, value); this.mem.delete(key); return; } catch (e) { this.full = true; }
    } else if (this.kind === 'cookie' && !big) {
      const enc = encodeURIComponent(value);
      if (enc.length <= this.COOKIE_MAX) {
        try { document.cookie = `${this.cookieName(key)}=${enc}; path=/; max-age=31536000; SameSite=Lax`; this.mem.delete(key); return; } catch (e) {}
      }
      this.full = true;
    }
    this.mem.set(key, value);
    StoreNote.show();
  },
  remove(key) {
    this.mem.delete(key);
    if (this.kind === 'local') { try { localStorage.removeItem(key); } catch (e) {} }
    else if (this.kind === 'cookie') { try { document.cookie = `${this.cookieName(key)}=; path=/; max-age=0; SameSite=Lax`; } catch (e) {} }
  }
};
/* The visible notice when something will not outlast the page. */
export const StoreNote = {
  text() {
    if (Store.kind === 'cookie') return 'This browser blocks local storage, so your profiles and settings are kept in cookies in this browser. The blind-trial history, study log and turn recordings last only until you close or reload this page: export your profile as JSON (under Data and profiles) to keep them.';
    if (Store.kind === 'memory') return 'This browser blocks storage, so nothing is kept after you close or reload this page. Export your profile as JSON (under Data and profiles) to keep it.';
    if (Store.full) return 'Browser storage is full or refused a change, so the newest changes are kept only until you close or reload this page. Export your profile as JSON to keep them.';
    return '';
  },
  show() {
    const el = document.getElementById('storeNote'); if (!el) return;
    const t = this.text();
    el.hidden = !t;
    if (t && el.textContent !== t) { el.textContent = t; Announce.say(t, 'storage'); }
  }
};

/* ============ Profiles ============ */
/* Each profile is a person's own copy of everything the lab remembers. Keys:
     earball:profiles             { schemaVersion, active, list: [{ id, name, created }] }
     earball:p:<id>:settings      { <control id>: string or boolean, theme, gyroBias, openGroups,
                                    introSeen, gentleScanFrom, activeQuestionnaire }
     earball:p:<id>:trials        blind-trial history (array)
     earball:p:<id>:study         study log (array of rows)
     earball:p:<id>:recs          turn recordings (array)
     earball:p:<id>:answers       dated answers about the person (array of { time, q, value, pns, qid, qver })
     earball:p:<id>:journal       experience journal notes (array, each with its answers by question id)
     earball:p:<id>:questionnaires every questionnaire the profile has used (array, in the file format)
   activeQuestionnaire is "<id>@<version>" of one in that list; without it the default is in use.
   There is one schema, version 1: this shape. The first run makes a profile named Default. */
export const PROFILE_SCHEMA = 1;
// The records kept per profile besides its settings; large, so never put in a cookie.
export const BIG_PARTS = ['trials', 'study', 'recs', 'answers', 'journal', 'questionnaires', 'yokes'];
// Settings kept with a profile that are not form controls.
const EXTRA_KEYS = ['theme', 'gyroBias', 'openGroups', 'introSeen', 'gentleScanFrom', 'activeQuestionnaire', 'listenChecks', 'studyPlan'];
// Downloaded file names start with this, and profile files carry this format name.
export const FILE_PREFIX = 'earball-lab';
export const PROFILE_FORMAT = 'earball-lab-profiles';
// The collapsible sections, whose open or closed state is kept with the profile.
export const GROUP_IDS = ['grpSource', 'grpScan', 'grpSplit', 'grpMotion', 'grpTurn', 'grpSound', 'studyBox', 'grpJournal', 'grpTraits', 'grpData'];
/* Saved listening checks, from a profile file: each part dated, with plain numbers. */
function cleanChecks(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = {}, date = t => typeof t === 'string' && !isNaN(Date.parse(t));
  for (const k of ['hp', 'stereo']) { const c = v[k]; if (c && date(c.time) && Number.isInteger(c.correct) && Number.isInteger(c.of) && c.of >= 1 && c.of <= 10 && c.correct >= 0 && c.correct <= c.of && typeof c.passed === 'boolean') out[k] = { time: c.time, correct: c.correct, of: c.of, passed: c.passed }; }
  const l = v.level; if (l && date(l.time) && Number.isFinite(l.vol) && l.vol >= 0 && l.vol <= 100) out.level = { time: l.time, vol: l.vol, gentle: !!l.gentle };
  return out;
}
// The profile index and the active profile's settings (cur), with the records of each profile.
export const Profiles = {
  INDEX: 'earball:profiles', idx: null, cur: {},
  key: (id, part) => `earball:p:${id}:${part}`,
  newId: () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
  init() {
    Store.init();
    let idx = null;
    try { idx = JSON.parse(Store.get(this.INDEX) || 'null'); } catch (e) {}
    if (!this.validIndex(idx)) idx = this.createFirst();
    if (!idx.list.some(p => p.id === idx.active)) idx.active = idx.list[0].id;
    this.idx = idx;
    this.cur = this.readSettings(idx.active);
  },
  validIndex(i) {
    return !!i && Array.isArray(i.list) && i.list.length > 0 && i.list.every(p => p && typeof p.id === 'string' && typeof p.name === 'string');
  },
  // The first run, or an index that cannot be read: one empty profile named Default.
  createFirst() {
    const id = this.newId();
    const idx = { schemaVersion: PROFILE_SCHEMA, active: id, list: [{ id, name: 'Default', created: new Date().toISOString() }] };
    Store.set(this.key(id, 'settings'), '{}');
    Store.set(this.INDEX, JSON.stringify(idx));
    return idx;
  },
  saveIndex() { Store.set(this.INDEX, JSON.stringify(this.idx)); },
  active() { return this.idx.list.find(p => p.id === this.idx.active); },
  readSettings(id) {
    try { const o = JSON.parse(Store.get(this.key(id, 'settings')) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
    catch (e) { return {}; }
  },
  writeSettings(id, o) {
    // In a cookie, only the values that differ from the starting ones, to stay small.
    let out = o;
    if (Store.kind === 'cookie') {
      out = {};
      for (const k in o) { const el = document.getElementById(k); if (!el || !el.hasAttribute('data-save') || String(o[k]) !== String(Settings.def(el))) out[k] = o[k]; }
    }
    Store.set(this.key(id, 'settings'), JSON.stringify(out));
  },
  saveCur() { this.writeSettings(this.idx.active, this.cur); },
  setExtra(k, v) { if (this.cur[k] === v) return; this.cur[k] = v; this.saveCur(); },
  // Every control's value (starting values filled in) plus the extras: what an export holds.
  fullSettings(id) {
    const o = id === this.idx.active ? this.cur : this.readSettings(id), out = {};
    document.querySelectorAll('[data-save]').forEach(el => { out[el.id] = Object.prototype.hasOwnProperty.call(o, el.id) ? o[el.id] : Settings.def(el); });
    for (const k of EXTRA_KEYS) if (o[k] != null) out[k] = o[k];
    return out;
  },
  getBig(part, id = this.idx.active) {
    try { const a = JSON.parse(Store.get(this.key(id, part), true) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  },
  setBig(part, arr, id = this.idx.active) { Store.set(this.key(id, part), JSON.stringify(arr), true); return true; },
  uniqueName(base, exceptId) {
    const name = (base || '').trim().slice(0, 40) || 'Profile';
    const taken = n => this.idx.list.some(p => p.id !== exceptId && p.name.toLowerCase() === n.toLowerCase());
    if (!taken(name)) return name;
    for (let i = 2; ; i++) { const n = `${name.slice(0, 36)} ${i}`; if (!taken(n)) return n; }
  },
  add(name, settings, data = {}, id) {
    const p = { id: id || this.newId(), name: this.uniqueName(name), created: new Date().toISOString() };
    this.idx.list.push(p);
    this.writeSettings(p.id, settings || {});
    for (const part of BIG_PARTS) if (data[part] && data[part].length) this.setBig(part, data[part], p.id);
    this.saveIndex();
    return p;
  },
  dropKeys(id) { Store.remove(this.key(id, 'settings')); for (const part of BIG_PARTS) Store.remove(this.key(id, part)); },
  // Exported as JSON: see the README for the schema.
  exportObj(ids) {
    return { format: PROFILE_FORMAT, schemaVersion: PROFILE_SCHEMA, exported: new Date().toISOString(),
      profiles: ids.map(id => {
        const p = this.idx.list.find(x => x.id === id);
        return { id: p.id, name: p.name, created: p.created, settings: this.fullSettings(id),
          trials: this.getBig('trials', id), studyLog: this.getBig('study', id), recordings: this.getBig('recs', id),
          questionnaire: this.questionnaireOf(id), questionnaires: this.getBig('questionnaires', id),
          answers: this.getBig('answers', id), journal: this.getBig('journal', id), yokes: this.getBig('yokes', id) };
      }) };
  },
  // The questionnaire a profile has in use, in the file format, or null when none can be read.
  questionnaireOf(id) {
    const s = id === this.idx.active ? this.cur : this.readSettings(id), lib = this.getBig('questionnaires', id).filter(isObj);
    const own = s.activeQuestionnaire && lib.find(x => qKey(x) === s.activeQuestionnaire);
    return own || Questions.DEFAULT || lib.filter(x => x.id === Q_DEFAULT_ID).pop() || null;
  },
  cleanSettings(o, rep) {
    const out = {};
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    for (const [k, v] of Object.entries(o)) {
      const el = /^[A-Za-z][A-Za-z0-9_-]*$/.test(k) ? document.getElementById(k) : null;
      let ok = false;
      // The question menu is filled from the profile's own questions, so any question id is kept.
      if (k === 'progTrait') { if (v === '' || qIdOk(v)) { out.progTrait = v; ok = true; } }
      else if (k === 'activeQuestionnaire') { if (typeof v === 'string' && /^[a-z][a-z0-9_-]{0,39}@[A-Za-z0-9._-]{1,20}$/.test(v)) { out.activeQuestionnaire = v; ok = true; } }
      else if (el && el.hasAttribute('data-save')) {
        if (el.type === 'checkbox' || el.type === 'radio') { if (typeof v === 'boolean') { out[k] = v; ok = true; } }
        else if (el.tagName === 'SELECT') { if ([...el.options].some(op => op.value === String(v))) { out[k] = String(v); ok = true; } }
        else if (el.type === 'range' || el.type === 'number') { const n = Number(v); if (v !== '' && v !== null && Number.isFinite(n)) { out[k] = String(Math.min(+el.max, Math.max(+el.min, n))); ok = true; } }
        else if (typeof v === 'string') { out[k] = v.slice(0, 200); ok = true; }
      } else if (k === 'theme') { if (v === 'auto' || v === 'light' || v === 'dark') { out.theme = v; ok = true; } }
      else if (k === 'gyroBias') { const n = Number(v); if (Number.isFinite(n) && Math.abs(n) < 100) { out.gyroBias = n; ok = true; } }
      else if (k === 'openGroups') { if (Array.isArray(v)) { out.openGroups = v.filter(g => GROUP_IDS.includes(g)); ok = true; } }
      else if (k === 'introSeen') { if (typeof v === 'boolean') { out.introSeen = v; ok = true; } }
      else if (k === 'gentleScanFrom') { const n = Number(v); if (v !== null && Number.isFinite(n) && n >= 0.25 && n <= 2) { out.gentleScanFrom = n; ok = true; } }
      else if (k === 'listenChecks') { const c = cleanChecks(v); if (c) { out.listenChecks = c; ok = true; } }
      else if (k === 'studyPlan') { if (Plan.valid(v)) { out.studyPlan = { id: v.id.slice(0, 40), created: String(v.created || ''), factor: v.factor, design: v.design === 'ABBA' ? 'ABBA' : 'balanced Latin square', rows: v.rows.map(r => r.slice()), step: v.step }; ok = true; } }
      if (!ok) rep.badSettings++;
    }
    return out;
  },
  cleanProfile(p, rep) {
    if (!p || typeof p !== 'object' || typeof p.name !== 'string' || !p.name.trim()) { rep.badProfiles++; return null; }
    const keep = (arr, fn) => { if (!Array.isArray(arr)) return []; const out = []; for (const x of arr) { const c = fn(x); if (c) out.push(c); else rep.badRecords++; } return out; };
    // Questionnaires are validated as strictly as a file loaded by hand; the one in use joins the list.
    const questionnaires = keep(p.questionnaires, x => Questions.validate(x).quest || null);
    // The one in use is also listed on its own: it joins the list only when the profile's
    // settings choose it and the list lacks it (the default in use needs no copy).
    if (p.questionnaire != null) {
      const a = Questions.validate(p.questionnaire).quest;
      if (!a) rep.badRecords++;
      else if (isObj(p.settings) && p.settings.activeQuestionnaire === qKey(a) && !questionnaires.some(x => qKey(x) === qKey(a))) questionnaires.push(a);
    }
    return { id: typeof p.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(p.id) ? p.id : null, name: p.name.trim().slice(0, 40),
      settings: this.cleanSettings(p.settings, rep),
      trials: keep(p.trials, History.clean), study: keep(p.studyLog, r => StudyLog.clean(r)), recs: keep(p.recordings, r => Recs.normalise(r)),
      answers: keep(p.answers, Answers.clean), journal: keep(p.journal, Journal.clean), questionnaires, yokes: keep(p.yokes, y => Yokes.clean(y)) };
  },
  /* Reads a profiles file. how: 'merge' adds new profiles and adds new records to a profile
     already here (same id), keeping its settings; 'replace' removes every profile first.
     Returns { error } or a report in words. */
  importText(text, how) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { error: 'That file is not JSON, so nothing was imported.' }; }
    if (!data || data.format !== PROFILE_FORMAT || !Array.isArray(data.profiles)) return { error: 'That file is not a profiles file from this lab, so nothing was imported.' };
    if (!Number.isInteger(data.schemaVersion) || data.schemaVersion < PROFILE_SCHEMA) return { error: 'That file has no valid schemaVersion, so nothing was imported.' };
    if (data.schemaVersion > PROFILE_SCHEMA) return { error: `That file was made by a newer version of the lab (schema ${data.schemaVersion}; this page reads ${PROFILE_SCHEMA}), so nothing was imported.` };
    const rep = { badProfiles: 0, badSettings: 0, badRecords: 0 };
    const clean = data.profiles.map(p => this.cleanProfile(p, rep)).filter(Boolean);
    if (!clean.length) return { error: 'No profile in that file could be read, so nothing was imported.' };
    const added = [], merged = [];
    let mergedActive = false;
    if (how === 'replace') {
      for (const p of this.idx.list) this.dropKeys(p.id);
      this.idx.list = [];
      const seen = new Set();
      for (const p of clean) {
        const id = p.id && !seen.has(p.id) ? p.id : this.newId(); seen.add(id);
        added.push(this.add(p.name, p.settings, p, id).name);
      }
      this.idx.active = this.idx.list[0].id; this.saveIndex();
    } else {
      for (const p of clean) {
        const here = p.id && this.idx.list.find(x => x.id === p.id);
        if (!here) { added.push(this.add(p.name, p.settings, p, p.id && !this.idx.list.some(x => x.id === p.id) ? p.id : null).name); continue; }
        const n = { trials: 0, study: 0, recs: 0, answers: 0, journal: 0, questionnaires: 0, yokes: 0, dup: 0 };
        const mergeInto = (part, rows, keyOf) => {
          const a = this.getBig(part, here.id), seen = new Set(a.map(keyOf));
          for (const r of rows) { const k = keyOf(r); if (seen.has(k)) { n.dup++; continue; } seen.add(k); a.push(r); n[part]++; }
          if (n[part]) this.setBig(part, part === 'study' ? a.sort((x, y) => Date.parse(x.time) - Date.parse(y.time)) : a, here.id);
        };
        mergeInto('trials', p.trials, History.key);
        mergeInto('study', p.study, StudyLog.key);
        mergeInto('recs', p.recs, r => r.id);
        mergeInto('answers', p.answers, Answers.key);
        mergeInto('journal', p.journal, r => r.id);
        mergeInto('questionnaires', p.questionnaires, x => isObj(x) ? qKey(x) : '');
        mergeInto('yokes', p.yokes || [], y => y.id);
        if (n.answers) this.setBig('answers', this.getBig('answers', here.id).sort((x, y) => Date.parse(x.time) - Date.parse(y.time)), here.id);
        merged.push({ name: here.name, ...n });
        if (here.id === this.idx.active) mergedActive = true;
      }
    }
    return { how, added, merged, mergedActive, rep };
  },
  reportWords(r) {
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const parts = [];
    if (r.how === 'replace') parts.push(`Replaced all profiles with ${plural(r.added.length, 'profile')} from the file: ${r.added.join(', ')}. Now using ${this.active().name}.`);
    else {
      if (r.added.length) parts.push(`Added ${plural(r.added.length, 'profile')}: ${r.added.join(', ')}.`);
      for (const m of r.merged) {
        const got = [m.trials && plural(m.trials, 'blind trial'), m.study && plural(m.study, 'study trial'), m.recs && plural(m.recs, 'recording'),
          m.answers && plural(m.answers, 'dated answer'), m.journal && plural(m.journal, 'journal note'), m.questionnaires && plural(m.questionnaires, 'questionnaire'),
          m.yokes && plural(m.yokes, 'yoked block')].filter(Boolean);
        parts.push(`Merged into ${m.name}: ${got.length ? got.join(', ') + ' added' : 'nothing new'}${m.dup ? `, ${plural(m.dup, 'record')} already there` : ''}; its settings were kept.`);
      }
    }
    const bad = [r.rep.badProfiles && plural(r.rep.badProfiles, 'profile'), r.rep.badSettings && plural(r.rep.badSettings, 'setting'), r.rep.badRecords && plural(r.rep.badRecords, 'record')].filter(Boolean);
    if (bad.length) parts.push(`Left out because they could not be read: ${bad.join(', ')}.`);
    return parts.join(' ');
  }
};

/* ============ Settings: controls remembered in the active profile ============ */
export const Settings = {
  def(el) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.defaultChecked;
    if (el.tagName === 'SELECT') { const o = [...el.options].find(x => x.defaultSelected) || el.options[0]; return o ? o.value : ''; }
    return el.defaultValue;
  },
  // Put every control to the active profile's value, or its starting value when it has none.
  load() {
    const o = Profiles.cur, has = k => Object.prototype.hasOwnProperty.call(o, k);
    document.querySelectorAll('[data-save]').forEach(el => {
      const v = has(el.id) ? o[el.id] : this.def(el);
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = v === true;
      else { el.value = String(v); if (el.tagName === 'SELECT' && el.value !== String(v)) el.value = this.def(el); }
    });
    // A radio group with nothing chosen falls back to its starting choice.
    const groups = new Set([...document.querySelectorAll('input[type=radio][data-save]')].map(r => r.name));
    for (const name of groups) {
      const rs = [...document.querySelectorAll(`input[name="${name}"][data-save]`)];
      if (!rs.some(r => r.checked)) rs.forEach(r => { r.checked = r.defaultChecked; });
    }
  },
  save(el) {
    if (!el || !el.hasAttribute || !el.hasAttribute('data-save')) return;
    if (el.type === 'radio') document.querySelectorAll(`input[name="${el.name}"][data-save]`).forEach(r => { Profiles.cur[r.id] = r.checked; });
    else Profiles.cur[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    Profiles.saveCur();
  },
  num: id => parseFloat($(id).value),
  on: id => $(id).checked
};

// The active profile's name as a file-name part, for downloads.
export const profileSlug = () => (Profiles.active().name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile');
