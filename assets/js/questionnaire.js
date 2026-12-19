/* Questionnaires: the file format and its strict validation, the default file, the
   questionnaires a profile has used, and looking a question up by id. */

import { Profiles, Store } from './profiles.js';
import { isObj } from './util.js';

/* The questions about you and the questions on each journal note are not written into this
   page. They come from a questionnaire file: assets/questionnaires/default.json, or a file the
   person loads for their profile. A file is validated strictly (known fields only, nine
   question types, capped sizes, no control characters) and everything in it is drawn with
   textContent, so no text in a file can become markup or run. The format is described in
   study.html (Write your own questions) and the README. */
export const Q_FORMAT = 'earball-questionnaire', Q_SCHEMA = 1, Q_DEFAULT_ID = 'earball-default';
// [WHY] Resolved from this module's own URL, so it is found from any folder, a subpath included.
const Q_DEFAULT_URL = new URL('../questionnaires/default.json', import.meta.url);
// The size limits of a questionnaire file.
export const Q_LIMITS = { bytes: 262144, sections: 20, questions: 200, perSection: 100, options: 30, label: 300, short: 60, help: 1000,
  title: 120, optLabel: 120, endLabel: 60, unit: 20, text: 500, longtext: 4000, scalePoints: 11, showIfValues: 30 };
const Q_TYPES = { single: 'single choice', multiple: 'multiple choice', scale: 'scale', yesno: 'yes, no or unsure',
  text: 'short text', longtext: 'long text', number: 'number', date: 'date', time: 'time' };
// The fields each type may have besides the common ones. Anything else in a question is refused.
const Q_TYPE_KEYS = { single: ['options'], multiple: ['options'], scale: ['min', 'max', 'step', 'minLabel', 'maxLabel'], yesno: [],
  text: ['maxLength'], longtext: ['maxLength'], number: ['unit', 'min', 'max', 'step'], date: [], time: [] };
const Q_COMMON = ['id', 'label', 'short', 'help', 'type', 'preferNotToSay', 'showIf', 'defaultFrom'];
const Q_TOP = ['format', 'schemaVersion', 'id', 'title', 'version', 'language', 'description', 'sections'];
const Q_SECTION = ['target', 'title', 'help', 'questions'];
// Where a section's questions are asked, in words.
export const Q_TARGETS = { profile: 'about you', journal: 'each journal note' };
// Types whose answers come from a fixed list: these can drive showIf and the progress filter.
export const Q_CHOICE = { single: true, multiple: true, yesno: true, scale: true };
const YESNO = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Unsure' }];
export const Q_ID = /^[a-z][a-z0-9_-]{0,39}$/, Q_VALUE = /^[a-z0-9][a-z0-9_-]{0,39}$/, Q_VERSION = /^[A-Za-z0-9._-]{1,20}$/;
const Q_LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3}$/;
// [HAZARD] Control characters and bidirectional overrides are refused outright: they could hide
// or reorder text in a label, which no escaping can undo once it is on screen.
const Q_BAD_CHARS = /[\u0000-\u001F\u007F-\u009F‪-‮⁦-⁩﻿]/;
export const Q_BAD_LONG = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩﻿]/;
// A questionnaire's key, "<id>@<version>", as kept in activeQuestionnaire.
export const qKey = q => `${q.id}@${q.version}`;
// A question id is also a key in stored notes, so names that every object already has
// ("constructor", "toString" and the like) are refused as well.
export const qIdOk = s => typeof s === 'string' && Q_ID.test(s) && !(s in Object.prototype);

// The questionnaires: validation, the default file, the profile's library and lookups.
export const Questions = {
  DEFAULT: null, state: 'loading', ready: null, libRaw: undefined, lib: [], cache: new Map(),
  /* Strict validation. Returns { quest } (a clean copy holding only known fields, in the file
     format, so it can be stored and exported as it is) or { error } in words. */
  validate(data) {
    const fail = msg => { throw new Error(msg); };
    const keysOnly = (o, allowed, where) => {
      for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(`${where} has a field "${clip(k)}" that this format does not have. The fields it may have are: ${allowed.join(', ')}.`);
    };
    const clip = s => String(s).slice(0, 40);
    const str = (v, where, max, { optional = false, long = false } = {}) => {
      if (v == null && optional) return undefined;
      if (typeof v !== 'string') fail(`${where} must be text.`);
      const t = v.trim();
      if (!t && !optional) fail(`${where} is empty.`);
      if (t.length > max) fail(`${where} is ${t.length} characters long; the most allowed is ${max}.`);
      if ((long ? Q_BAD_LONG : Q_BAD_CHARS).test(t)) fail(`${where} holds a control character or a direction override, which is not allowed.`);
      return t || undefined;
    };
    const int = (v, where, lo, hi) => {
      if (!Number.isInteger(v) || v < lo || v > hi) fail(`${where} must be a whole number from ${lo} to ${hi}.`);
      return v;
    };
    const num = (v, where) => { if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e9) fail(`${where} must be a number.`); return v; };
    try {
      if (!isObj(data)) fail('The file is not a questionnaire: it must be one JSON object.');
      if (data.format !== Q_FORMAT) fail(`The file is not a questionnaire for this lab: its "format" must be "${Q_FORMAT}".`);
      if (data.schemaVersion !== Q_SCHEMA) fail(`The file has schemaVersion ${clip(JSON.stringify(data.schemaVersion))}; this page reads schemaVersion ${Q_SCHEMA} only.`);
      keysOnly(data, Q_TOP, 'The questionnaire');
      const out = { format: Q_FORMAT, schemaVersion: Q_SCHEMA };
      if (typeof data.id !== 'string' || !Q_ID.test(data.id)) fail('The questionnaire "id" must be a short lowercase name: a letter, then letters, digits, "-" or "_", at most 40 characters.');
      out.id = data.id;
      out.title = str(data.title, 'The title', Q_LIMITS.title);
      const ver = typeof data.version === 'number' && Number.isInteger(data.version) && data.version >= 0 ? String(data.version) : data.version;
      if (typeof ver !== 'string' || !Q_VERSION.test(ver)) fail('The "version" must be a number or a short text of letters, digits, ".", "-" or "_", at most 20 characters.');
      out.version = ver;
      if (typeof data.language !== 'string' || !Q_LANG.test(data.language)) fail('The "language" must be a language tag such as "en" or "en-GB".');
      out.language = data.language;
      const desc = str(data.description, 'The description', Q_LIMITS.help, { optional: true });
      if (desc) out.description = desc;
      if (!Array.isArray(data.sections) || !data.sections.length) fail('The questionnaire needs a list of "sections", with at least one.');
      if (data.sections.length > Q_LIMITS.sections) fail(`The questionnaire has ${data.sections.length} sections; the most allowed is ${Q_LIMITS.sections}.`);
      const seen = new Map(); let total = 0;
      out.sections = data.sections.map((s, si) => {
        const sw = `Section ${si + 1}`;
        if (!isObj(s)) fail(`${sw} must be an object.`);
        keysOnly(s, Q_SECTION, sw);
        if (!Q_TARGETS[s.target]) fail(`${sw} has the target ${clip(JSON.stringify(s.target))}; it must be "profile" (dated answers about you) or "journal" (asked on each journal note).`);
        const sec = { target: s.target, title: str(s.title, `The title of ${sw.toLowerCase()}`, Q_LIMITS.title) };
        const sh = str(s.help, `The help of ${sw.toLowerCase()}`, Q_LIMITS.help, { optional: true }); if (sh) sec.help = sh;
        if (!Array.isArray(s.questions) || !s.questions.length) fail(`${sw} needs a list of "questions", with at least one.`);
        if (s.questions.length > Q_LIMITS.perSection) fail(`${sw} has ${s.questions.length} questions; the most allowed in one section is ${Q_LIMITS.perSection}.`);
        total += s.questions.length;
        if (total > Q_LIMITS.questions) fail(`The questionnaire has more than ${Q_LIMITS.questions} questions, the most allowed.`);
        sec.questions = s.questions.map((q, qi) => {
          let w = `${sw}, question ${qi + 1}`;
          if (!isObj(q)) fail(`${w} must be an object.`);
          if (!qIdOk(q.id)) fail(`${w} needs an "id": a short lowercase name, a letter then letters, digits, "-" or "_", at most 40 characters, and not a word kept for the page's own use such as "constructor".`);
          w += ` ("${q.id}")`;
          if (seen.has(q.id)) fail(`${w} uses the same id as an earlier question; every id must be different.`);
          if (typeof q.type !== 'string' || !Q_TYPES[q.type]) fail(`${w} has the type ${clip(JSON.stringify(q.type))}, which this page does not know. The types are: ${Object.keys(Q_TYPES).join(', ')}.`);
          keysOnly(q, Q_COMMON.concat(Q_TYPE_KEYS[q.type]), `${w}, a ${Q_TYPES[q.type]} question,`);
          const o = { id: q.id, label: str(q.label, `The label of ${w}`, Q_LIMITS.label) };
          const short = str(q.short, `The short name of ${w}`, Q_LIMITS.short, { optional: true }); if (short) o.short = short;
          const help = str(q.help, `The help of ${w}`, Q_LIMITS.help, { optional: true }); if (help) o.help = help;
          o.type = q.type;
          if (q.preferNotToSay != null && typeof q.preferNotToSay !== 'boolean') fail(`In ${w}, "preferNotToSay" must be true or false.`);
          o.preferNotToSay = q.preferNotToSay !== false;
          if (q.type === 'single' || q.type === 'multiple') {
            const min = q.type === 'single' ? 2 : 1;
            if (!Array.isArray(q.options) || q.options.length < min) fail(`${w} needs a list of "options", with at least ${min}.`);
            if (q.options.length > Q_LIMITS.options) fail(`${w} has ${q.options.length} options; the most allowed is ${Q_LIMITS.options}.`);
            const vals = new Set();
            o.options = q.options.map((op, oi) => {
              const ow = `option ${oi + 1} of ${w}`;
              if (!isObj(op)) fail(`The ${ow} must be an object with a value and a label.`);
              keysOnly(op, ['value', 'label'], `The ${ow}`);
              if (typeof op.value !== 'string' || !Q_VALUE.test(op.value)) fail(`The value of ${ow} must be a short lowercase code: letters, digits, "-" or "_", at most 40 characters.`);
              if (op.value === 'pns') fail(`The value of ${ow} is "pns", which is kept for "Prefer not to say".`);
              if (vals.has(op.value)) fail(`The value "${op.value}" appears twice in ${w}.`);
              vals.add(op.value);
              return { value: op.value, label: str(op.label, `The label of ${ow}`, Q_LIMITS.optLabel) };
            });
          } else if (q.type === 'scale') {
            o.min = int(q.min, `The "min" of ${w}`, -100, 100);
            o.max = int(q.max, `The "max" of ${w}`, -100, 100);
            o.step = q.step == null ? 1 : int(q.step, `The "step" of ${w}`, 1, 200);
            if (o.max <= o.min) fail(`In ${w}, "max" must be more than "min".`);
            if ((o.max - o.min) % o.step) fail(`In ${w}, the steps must land exactly on "max".`);
            const points = (o.max - o.min) / o.step + 1;
            if (points > Q_LIMITS.scalePoints) fail(`${w} has ${points} points; a scale may have at most ${Q_LIMITS.scalePoints}.`);
            const lo = str(q.minLabel, `The "minLabel" of ${w}`, Q_LIMITS.endLabel, { optional: true }); if (lo) o.minLabel = lo;
            const hi = str(q.maxLabel, `The "maxLabel" of ${w}`, Q_LIMITS.endLabel, { optional: true }); if (hi) o.maxLabel = hi;
          } else if (q.type === 'text' || q.type === 'longtext') {
            const cap = Q_LIMITS[q.type];
            o.maxLength = q.maxLength == null ? (q.type === 'text' ? 200 : 2000) : int(q.maxLength, `The "maxLength" of ${w}`, 1, cap);
          } else if (q.type === 'number') {
            const unit = str(q.unit, `The unit of ${w}`, Q_LIMITS.unit, { optional: true }); if (unit) o.unit = unit;
            if (q.min != null) o.min = num(q.min, `The "min" of ${w}`);
            if (q.max != null) o.max = num(q.max, `The "max" of ${w}`);
            if (o.min != null && o.max != null && o.max <= o.min) fail(`In ${w}, "max" must be more than "min".`);
            if (q.step != null) { o.step = num(q.step, `The "step" of ${w}`); if (o.step <= 0) fail(`In ${w}, "step" must be more than 0.`); }
          }
          if (q.showIf != null) {
            const si2 = q.showIf, sw2 = `The "showIf" of ${w}`;
            if (!isObj(si2)) fail(`${sw2} must be an object: { "question": an earlier question's id, "equals": a value or a list of values }.`);
            keysOnly(si2, ['question', 'equals'], sw2);
            const src = typeof si2.question === 'string' ? seen.get(si2.question) : null;
            if (!src) fail(`${sw2} must name an earlier question in this file.`);
            if (src.target !== s.target) fail(`${sw2} names "${si2.question}", which is asked ${Q_TARGETS[src.target]}; it must be asked in the same place as this question.`);
            if (!Q_CHOICE[src.q.type]) fail(`${sw2} names "${si2.question}", a ${Q_TYPES[src.q.type]} question; it must name a single choice, multiple choice, yes or no, or scale question.`);
            const want = Array.isArray(si2.equals) ? si2.equals : [si2.equals];
            if (!want.length || want.length > Q_LIMITS.showIfValues) fail(`${sw2} needs "equals": one value, or a list of 1 to ${Q_LIMITS.showIfValues} values.`);
            const okVals = this.codes(src.q).map(String);
            for (const v of want) if ((typeof v !== 'string' && typeof v !== 'number') || !okVals.includes(String(v))) fail(`${sw2} compares with ${clip(JSON.stringify(v))}, which is not an answer of "${si2.question}". Its answers are: ${okVals.join(', ')}.`);
            o.showIf = { question: si2.question, equals: want.map(v => src.q.type === 'scale' ? Number(v) : String(v)) };
          }
          if (q.defaultFrom != null) {
            const dw = `The "defaultFrom" of ${w}`;
            if (s.target !== 'journal') fail(`${dw} is only for journal questions: it fills in an answer from a question about you.`);
            const src = typeof q.defaultFrom === 'string' ? seen.get(q.defaultFrom) : null;
            if (!src || src.target !== 'profile') fail(`${dw} must name a question about you (target "profile") earlier in this file.`);
            if (src.q.type !== q.type) fail(`${dw} names "${q.defaultFrom}", a ${Q_TYPES[src.q.type]} question; it must be of the same type as this one.`);
            o.defaultFrom = q.defaultFrom;
          }
          seen.set(q.id, { q: o, target: s.target });
          return o;
        });
        return sec;
      });
      return { quest: out };
    } catch (e) { return { error: e.message }; }
  },
  // Reads a file's text: size and JSON first, then validate.
  parse(text) {
    if (typeof text !== 'string') return { error: 'The file could not be read.' };
    if (text.length > Q_LIMITS.bytes) return { error: `The file is ${Math.round(text.length / 1024)} kilobytes; a questionnaire may be at most ${Q_LIMITS.bytes / 1024} kilobytes.` };
    let data;
    try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (e) { return { error: 'The file is not valid JSON.' }; }
    return this.validate(data);
  },
  // The answers a choice-like question can have, as codes.
  codes(q) {
    if (q.type === 'yesno') return YESNO.map(o => o.value);
    if (q.type === 'scale') { const a = []; for (let v = q.min; v <= q.max; v += q.step) a.push(v); return a; }
    return (q.options || []).map(o => o.value);
  },
  options(q) {
    if (q.type === 'yesno') return YESNO;
    if (q.type === 'scale') return this.codes(q).map(v => ({ value: v, label: this.scaleWords(q, v) }));
    return q.options || [];
  },
  scaleWords(q, v) {
    const end = v === q.min && q.minLabel ? `, ${q.minLabel}` : v === q.max && q.maxLabel ? `, ${q.maxLabel}` : '';
    return `${v} of ${q.max}${q.min > 1 || q.min < 0 ? ` (from ${q.min})` : ''}${end}`;
  },
  // A compiled questionnaire: flat question list with its target, and a lookup by id.
  compile(quest) {
    if (!quest) return null;
    const k = qKey(quest), hit = this.cache.get(k);
    if (hit && hit.quest === quest) return hit;
    const byId = new Map(), list = [];
    for (const s of quest.sections) for (const q of s.questions) { const e = { ...q, target: s.target }; byId.set(q.id, e); list.push(e); }
    const c = { quest, key: k, byId, list, of: t => list.filter(q => q.target === t) };
    this.cache.set(k, c);
    return c;
  },
  // Every questionnaire this profile has used, validated again on the way in from storage.
  library() {
    const raw = Store.get(Profiles.key(Profiles.idx.active, 'questionnaires'), true);
    if (raw === this.libRaw) return this.lib;
    this.libRaw = raw; this.lib = [];
    for (const x of Profiles.getBig('questionnaires')) { const r = this.validate(x); if (r.quest) this.lib.push(r.quest); }
    return this.lib;
  },
  // Keeps a copy in the profile's library, replacing one with the same id and version.
  remember(quest) {
    const lib = this.library().filter(x => qKey(x) !== qKey(quest));
    lib.push(quest);
    Profiles.setBig('questionnaires', lib);
  },
  // The active questionnaire, compiled: the profile's choice, else the default (from the
  // file, or the profile's own copy of it when the file cannot be read). null: none yet.
  active() {
    const k = Profiles.cur.activeQuestionnaire, lib = this.library();
    if (k) { const q = lib.find(x => qKey(x) === k); if (q) return this.compile(q); }
    if (this.DEFAULT) return this.compile(this.DEFAULT);
    const copies = lib.filter(x => x.id === Q_DEFAULT_ID);
    return copies.length ? this.compile(copies[copies.length - 1]) : null;
  },
  usingDefault() { const k = Profiles.cur.activeQuestionnaire; return !k || !this.library().some(x => qKey(x) === k); },
  /* A question by id, wherever it was last defined: the active questionnaire first, then the
     profile's library from newest to oldest, then the default. current: in the active one. */
  find(id) {
    const a = this.active();
    if (a && a.byId.has(id)) return { q: a.byId.get(id), current: true, quest: a.quest };
    const lib = this.library();
    for (let i = lib.length - 1; i >= 0; i--) { const c = this.compile(lib[i]); if (c.byId.has(id)) return { q: c.byId.get(id), current: false, quest: c.quest }; }
    if (this.DEFAULT) { const c = this.compile(this.DEFAULT); if (c.byId.has(id)) return { q: c.byId.get(id), current: false, quest: c.quest }; }
    return null;
  },
  name(id) { const f = this.find(id); return f ? (f.q.short || f.q.label) : id; },
  // Question ids for a target: the active questionnaire's in order, then any others named in
  // `extra` (ids with answers on record), so removed questions still show and export.
  ids(target, extra = []) {
    const a = this.active(), out = a ? a.of(target).map(q => q.id) : [];
    for (const id of extra) if (!out.includes(id)) out.push(id);
    return out;
  },
  /* A form value made valid for question q: the value, null when empty, or undefined when it
     cannot be this question's answer (out of range, not one of the options, too long). */
  normValue(q, v) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
    switch (q.type) {
      case 'single': case 'yesno': return this.codes(q).includes(v) ? v : undefined;
      case 'multiple': {
        if (!Array.isArray(v)) return undefined;
        const codes = this.codes(q), ok = codes.filter(c => v.includes(c));
        return ok.length === new Set(v).size ? ok : undefined;
      }
      case 'scale': { const n = Number(v); return this.codes(q).includes(n) ? n : undefined; }
      case 'number': {
        const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.').replace(/^−/, '-'));
        if (!Number.isFinite(n) || (q.min != null && n < q.min) || (q.max != null && n > q.max)) return undefined;
        return n;
      }
      case 'text': case 'longtext': {
        const t = String(v).trim();
        if (!t) return null;
        return t.length > q.maxLength || (q.type === 'text' ? Q_BAD_CHARS : Q_BAD_LONG).test(t) ? undefined : t;
      }
      case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) ? v : undefined;
      case 'time': return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined;
    }
    return undefined;
  },
  // An answer in words: { value, pns } or null.
  words(id, a) {
    if (!a || (a.value == null && !a.pns)) return 'not answered';
    if (a.pns) return 'Prefer not to say';
    const f = this.find(id), q = f && f.q, v = a.value;
    if (!q) return Array.isArray(v) ? v.join(', ') : String(v);
    if (q.type === 'scale') return this.scaleWords(q, v);
    if (q.type === 'number') return `${v}${q.unit ? ' ' + q.unit : ''}`;
    if (Q_CHOICE[q.type]) { const name = c => (this.options(q).find(o => o.value === c) || { label: String(c) }).label; return Array.isArray(v) ? v.map(name).join(', ') : name(v); }
    return String(v);
  },
  // An answer as a CSV cell: '' not answered, 'pns', a code, codes joined by ';', or the text.
  code: a => !a ? '' : a.pns ? 'pns' : a.value == null ? '' : Array.isArray(a.value) ? a.value.join(';') : a.value,
  // The default questionnaire file. Opened from disk, a browser refuses to read it; the
  // profile's own copy is then used, or the person can load the file with the picker.
  loadDefault() {
    this.ready = fetch(Q_DEFAULT_URL, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('status ' + r.status); return r.text(); })
      .then(t => { const r = this.parse(t); if (r.error) throw new Error(r.error); this.DEFAULT = r.quest; this.state = 'ready'; })
      .catch(() => { this.state = 'failed'; });
    return this.ready;
  }
};
