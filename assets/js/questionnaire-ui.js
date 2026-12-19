/* Drawing a questionnaire as a form (QForm), and the questionnaire in use with the controls
   that load, export and reset it (QuestionsUI). */

import { Answers } from './answers.js';
import { Journal } from './journal.js';
import { FILE_PREFIX, Profiles } from './profiles.js';
import { Q_CHOICE, Q_LIMITS, Q_TARGETS, qKey, Questions } from './questionnaire.js';
import { $, cap1, saveFile } from './util.js';
import { Progress } from './study/progress.js';
import { Announce, note } from './ui/announce.js';

/* Each question is a fieldset with a legend (its label); help text and any error are tied to
   it with aria-describedby. Choices, yes or no and scales are radio buttons with "Not
   answered" first (tick boxes for multiple choice); a scale's choices carry their value in
   words. Text, number, date and time questions are one field labelled by the legend, with a
   "Prefer not to say" tick box. Element ids: <prefix>-<question id>:<value> for a choice and
   <prefix>-<question id>::<part> for the rest; ids and values cannot hold ":" so they never
   collide. showIf hides a question until the answer it depends on matches. */
export const QForm = {
  defaults: { qp: new Map(), qj: new Map() },
  id: (p, q, part) => `${p}-${q}::${part}`,
  build(p, box, list, sections) {
    box.textContent = '';
    if (!sections.length) return;
    for (const s of sections) {
      const wrap = document.createElement('div'); wrap.className = 'q-section';
      const h = document.createElement('h4'); h.className = 'h6 mt-2 mb-1'; h.textContent = s.title; wrap.append(h);
      if (s.help) { const ph = document.createElement('p'); ph.className = 'small text-body-secondary mb-1'; ph.textContent = s.help; wrap.append(ph); }
      for (const q of s.questions) wrap.append(this.question(p, q));
      box.append(wrap);
    }
    this.showIf(p, list, false);
  },
  question(p, q) {
    const fs = document.createElement('fieldset'); fs.className = 'q-item mb-2'; fs.id = this.id(p, q.id, 'set'); fs.dataset.q = q.id;
    const lg = document.createElement('legend'); lg.className = 'small fw-semibold mb-0'; lg.id = this.id(p, q.id, 'legend'); lg.textContent = q.label; fs.append(lg);
    const helpId = this.id(p, q.id, 'help'), errId = this.id(p, q.id, 'error'), desc = [];
    const helpText = [q.help, q.type === 'number' ? this.rangeWords(q) : '', q.type === 'text' || q.type === 'longtext' ? `At most ${q.maxLength} characters.` : ''].filter(Boolean).join(' ');
    if (helpText) { const hp = document.createElement('p'); hp.className = 'form-text mt-0 mb-1'; hp.id = helpId; hp.textContent = helpText; fs.append(hp); desc.push(helpId); }
    const check = (type, name, value, text, idv) => {
      const d = document.createElement('div'); d.className = 'form-check form-check-inline';
      const inp = document.createElement('input'); inp.className = 'form-check-input'; inp.type = type; inp.name = name; inp.id = idv; inp.value = String(value);
      const lb = document.createElement('label'); lb.className = 'form-check-label'; lb.htmlFor = idv; lb.textContent = text;
      d.append(inp, lb); return d;
    };
    const name = `${p}-${q.id}`;
    if (Q_CHOICE[q.type]) {
      const multi = q.type === 'multiple', type = multi ? 'checkbox' : 'radio';
      if (!multi) fs.append(check(type, name, '', 'Not answered', this.id(p, q.id, 'unset')));
      for (const o of Questions.options(q)) fs.append(check(type, name, o.value, q.type === 'scale' ? this.scaleLabel(q, o.value) : o.label, `${name}:${o.value}`));
      if (q.preferNotToSay) fs.append(check(type, name, 'pns', 'Prefer not to say', `${name}:pns`));
      if (desc.length) fs.setAttribute('aria-describedby', desc.join(' '));
    } else {
      const big = q.type === 'longtext', inp = document.createElement(big ? 'textarea' : 'input');
      inp.className = 'form-control q-input'; inp.id = this.id(p, q.id, 'input'); inp.name = name;
      if (big) inp.rows = 3;
      else inp.type = { text: 'text', number: 'number', date: 'date', time: 'time' }[q.type];
      if (q.type === 'text' || big) inp.maxLength = q.maxLength;
      if (q.type === 'text') inp.autocomplete = 'off';
      if (q.type === 'number') { inp.inputMode = 'decimal'; if (q.min != null) inp.min = q.min; if (q.max != null) inp.max = q.max; inp.step = q.step != null ? q.step : 'any'; }
      inp.setAttribute('aria-labelledby', lg.id);
      if (desc.length) inp.setAttribute('aria-describedby', desc.join(' '));
      const row = document.createElement('div'); row.className = 'q-field-row';
      row.append(inp);
      if (q.type === 'number' && q.unit) { const u = document.createElement('span'); u.className = 'q-unit small'; u.setAttribute('aria-hidden', 'true'); u.textContent = q.unit; row.append(u); }
      fs.append(row);
      if (q.preferNotToSay) fs.append(check('checkbox', name + '-pns', 'pns', 'Prefer not to say', this.id(p, q.id, 'pns')));
    }
    const er = document.createElement('p'); er.className = 'q-error small mb-0'; er.id = errId; er.hidden = true; fs.append(er);
    return fs;
  },
  scaleLabel(q, v) { return v === q.min && q.minLabel ? `${v}, ${q.minLabel}` : v === q.max && q.maxLabel ? `${v}, ${q.maxLabel}` : String(v); },
  rangeWords(q) {
    const u = q.unit ? ` ${q.unit}` : '';
    return q.min != null && q.max != null ? `A number from ${q.min} to ${q.max}${u}.` : q.min != null ? `A number, at least ${q.min}${u}.` : q.max != null ? `A number, at most ${q.max}${u}.` : `A number${q.unit ? ', in ' + q.unit : ''}.`;
  },
  set(p, id) { return $(this.id(p, id, 'set')); },
  // The raw form value of one question: { raw, pns }.
  raw(p, q) {
    const name = `${p}-${q.id}`;
    if (Q_CHOICE[q.type]) {
      const on = [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(i => i.value);
      if (on.includes('pns')) return { raw: null, pns: true, alone: on.length === 1 };
      return { raw: q.type === 'multiple' ? on : on[0] || null, pns: false };
    }
    const inp = $(this.id(p, q.id, 'input')), pb = $(this.id(p, q.id, 'pns'));
    if (pb && pb.checked) return { raw: null, pns: true, alone: !inp.value.trim() };
    // A number box holding text the browser cannot read reports '' but is not empty.
    if (q.type === 'number' && inp.validity && inp.validity.badInput) return { raw: NaN, pns: false };
    return { raw: inp.value, pns: false };
  },
  visible(p, id) { const s = this.set(p, id); return !!s && !s.hidden; },
  /* Every visible question's answer, made valid, and the errors in words. A question hidden by
     showIf is left out, so its answer on record stays as it was. */
  read(p, list) {
    const values = new Map(), errors = [];
    for (const q of list) {
      if (!this.visible(p, q.id)) continue;
      const r = this.raw(p, q);
      if (r.pns) { values.set(q.id, { value: null, pns: true }); continue; }
      const v = Questions.normValue(q, r.raw);
      if (v === undefined) errors.push({ q, msg: this.errorWords(q) });
      else values.set(q.id, { value: v, pns: false });
    }
    return { values, errors };
  },
  errorWords(q) {
    if (q.type === 'number') return this.rangeWords(q).replace(/^A number/, 'This needs a number').replace(/\.$/, '') + '.';
    if (q.type === 'date') return 'This needs a whole date: year, month and day.';
    if (q.type === 'time') return 'This needs a time: hours and minutes.';
    if (q.type === 'text' || q.type === 'longtext') return `This is longer than ${q.maxLength} characters, or holds a character that is not allowed.`;
    return 'This answer is not one of the choices.';
  },
  clearErrors(p, list) {
    for (const q of list) {
      const er = $(this.id(p, q.id, 'error')); if (!er || er.hidden) continue;
      er.hidden = true; er.textContent = '';
      const tgt = Q_CHOICE[q.type] ? this.set(p, q.id) : $(this.id(p, q.id, 'input'));
      tgt.removeAttribute('aria-invalid');
      const d = (tgt.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== er.id).join(' ');
      if (d) tgt.setAttribute('aria-describedby', d); else tgt.removeAttribute('aria-describedby');
    }
  },
  // Each error shown under its question and tied to it, all of them said in words, and focus
  // on the first field that needs a change.
  showErrors(p, errors, msgId) {
    let first = null;
    for (const { q, msg } of errors) {
      const er = $(this.id(p, q.id, 'error')); er.textContent = msg; er.hidden = false;
      const tgt = Q_CHOICE[q.type] ? this.set(p, q.id) : $(this.id(p, q.id, 'input'));
      tgt.setAttribute('aria-invalid', 'true');
      const d = (tgt.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
      if (!d.includes(er.id)) tgt.setAttribute('aria-describedby', d.concat(er.id).join(' '));
      if (!first) first = Q_CHOICE[q.type] ? (this.set(p, q.id).querySelector('input:checked') || this.set(p, q.id).querySelector('input')) : tgt;
    }
    const n = errors.length;
    note(msgId, `Nothing was saved: ${n} answer${n === 1 ? ' needs' : 's need'} a change. ` + errors.map(e => `${cap1(e.q.short || e.q.label)}: ${e.msg}`).join(' '), msgId);
    if (first) first.focus();
  },
  // Puts answers (a Map of id to { value, pns }) into the form; missing ones are not answered.
  fill(p, list, answers) {
    this.clearErrors(p, list);
    for (const q of list) {
      const a = answers.get(q.id), name = `${p}-${q.id}`;
      if (Q_CHOICE[q.type]) {
        const want = !a ? [] : a.pns ? ['pns'] : a.value == null ? [] : (Array.isArray(a.value) ? a.value : [a.value]).map(String);
        for (const inp of document.querySelectorAll(`input[name="${name}"]`)) inp.checked = want.length ? want.includes(inp.value) : inp.value === '';
      } else {
        const inp = $(this.id(p, q.id, 'input')), pb = $(this.id(p, q.id, 'pns'));
        if (!inp) continue;
        inp.value = a && !a.pns && a.value != null ? String(a.value) : '';
        if (pb) pb.checked = !!(a && a.pns);
      }
    }
    this.showIf(p, list, false);
  },
  // The current form value of a choice-like question, as codes, for showIf.
  current(p, q) {
    if (!this.visible(p, q.id)) return [];
    const r = this.raw(p, q);
    if (r.pns || r.raw == null) return [];
    return (Array.isArray(r.raw) ? r.raw : [r.raw]).map(String);
  },
  showIf(p, list, say) {
    const byId = new Map(list.map(q => [q.id, q])), shown = [];
    // In file order, so a question that depends on a hidden one is hidden as well.
    for (const q of list) {
      if (!q.showIf) continue;
      const src = byId.get(q.showIf.question), set = this.set(p, q.id); if (!set) continue;
      const on = !!src && this.current(p, src).some(v => q.showIf.equals.map(String).includes(v));
      if (on && set.hidden) shown.push(q);
      set.hidden = !on;
    }
    if (say && shown.length) Announce.say(`${shown.length === 1 ? 'A follow-up question is' : shown.length + ' follow-up questions are'} now shown after this one: ${shown.map(q => q.label).join('; ')}`, 'showif');
  }
};

/* ============ The questionnaire in use, and the controls that change it ============ */
export const QuestionsUI = {
  // Draws both forms, the progress view's question menu and the summary line, from the
  // active questionnaire. Called when a profile is applied and when the questions change.
  build() {
    const c = Questions.active();
    const sec = t => c ? c.quest.sections.filter(s => s.target === t) : [];
    for (const [p, box, t] of [['qp', $('trFields'), 'profile'], ['qj', $('jFields'), 'journal']]) {
      QForm.build(p, box, c ? c.of(t) : [], sec(t));
      box.lang = c && c.quest.language !== document.documentElement.lang ? c.quest.language : '';
      if (!box.lang) box.removeAttribute('lang');
      if (!c || !c.of(t).length) {
        const m = document.createElement('p'); m.className = 'small text-body-secondary mb-0';
        m.textContent = !c ? this.missingWords() : `The questions in use ask nothing ${Q_TARGETS[t]}.`;
        box.append(m);
      }
    }
    $('trSave').disabled = !c || !c.of('profile').length;
    this.summary();
    Progress.syncTraitOptions();
  },
  missingWords() {
    return Questions.state === 'loading' ? 'Loading the questions…'
      : 'The default questions could not be read. A page opened straight from a file on disk is not allowed to read other files: load assets/questionnaires/default.json with "Load questions from a file" above, or serve the folder as the README describes.';
  },
  summary() {
    const c = Questions.active(), el = $('qsActive');
    $('qsExport').disabled = !c;
    $('qsDefault').disabled = Questions.usingDefault();
    if (!c) { el.textContent = this.missingWords(); return; }
    const np = c.of('profile').length, nj = c.of('journal').length;
    el.textContent = `In use: "${c.quest.title}", version ${c.quest.version}${Questions.usingDefault() ? ', the default' : ''}. ${np} question${np === 1 ? '' : 's'} about you and ${nj} on each journal note.`;
  },
  describeWords() {
    const c = Questions.active();
    return c ? `Questions: ${c.quest.title}, version ${c.quest.version}${Questions.usingDefault() ? ', the default' : ''}.` : 'Questions: not loaded.';
  },
  // After the questions change: redraw, keep a journal edit going, and refill both forms.
  refresh() {
    const text = $('jText').value;
    this.build();
    Answers.render();
    const e = Journal.editing && Journal.load().find(x => x.id === Journal.editing);
    Journal.setForm(e || null); $('jText').value = text;
    Journal.render(); Progress.render();
  },
  use(quest, how) {
    const before = Questions.active();
    Questions.remember(quest);
    Profiles.setExtra('activeQuestionnaire', qKey(quest));
    this.refresh();
    const c = Questions.active(), np = c.of('profile').length, nj = c.of('journal').length;
    let msg = `${how} "${quest.title}", version ${quest.version}: ${np} question${np === 1 ? '' : 's'} about you and ${nj} on each journal note.`;
    if (before && before.quest.id === quest.id && before.quest.version !== quest.version) {
      const was = new Set(before.list.map(q => q.id)), now = new Set(c.list.map(q => q.id));
      const added = c.list.filter(q => !was.has(q.id)).length, gone = before.list.filter(q => !now.has(q.id)).length;
      msg += ` It replaces version ${before.quest.version}: ${added} question${added === 1 ? '' : 's'} added, ${gone} no longer asked.`;
    }
    msg += ' Every earlier answer is kept; answers to questions that are no longer asked stay in the history and the downloads, marked as not in the current questions.';
    note('qsMsg', msg, 'questions');
  },
  async loadFile(file) {
    if (!file) return;
    if (file.size > Q_LIMITS.bytes) { note('qsMsg', `That file was not loaded, and the questions in use are unchanged. It is ${Math.round(file.size / 1024)} kilobytes; a questionnaire may be at most ${Q_LIMITS.bytes / 1024} kilobytes.`, 'questions'); return; }
    let text = null;
    try { text = await file.text(); } catch (e) {}
    const r = Questions.parse(text);
    if (r.error) { note('qsMsg', `That file was not loaded, and the questions in use are unchanged. ${r.error}`, 'questions'); return; }
    this.use(r.quest, 'Now using');
  },
  useDefault() {
    if (Questions.usingDefault()) { note('qsMsg', 'The default questions are already in use.', 'questions'); return; }
    delete Profiles.cur.activeQuestionnaire; Profiles.saveCur();
    this.refresh();
    const c = Questions.active();
    note('qsMsg', c ? `Back to the default questions, "${c.quest.title}", version ${c.quest.version}. Every earlier answer is kept.` : `Back to the default questions. ${this.missingWords()}`, 'questions');
  },
  exportActive() {
    const c = Questions.active(); if (!c) return;
    const slug = `${c.quest.id}-v${c.quest.version}`.replace(/[^A-Za-z0-9._-]+/g, '-');
    saveFile(`${FILE_PREFIX}-questions-${slug}.json`, JSON.stringify(c.quest, null, 2) + '\n', 'application/json');
    note('qsMsg', `Downloading "${c.quest.title}", version ${c.quest.version}, as a JSON file.`, 'questions');
  },
  wire() {
    $('qsLoadBtn').addEventListener('click', () => $('qsFile').click());
    $('qsFile').addEventListener('change', async e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; await this.loadFile(f); });
    $('qsExport').addEventListener('click', () => this.exportActive());
    $('qsDefault').addEventListener('click', () => this.useDefault());
    // Dropping a file on the box loads it, where the device can drag and drop.
    const box = $('qsBox'), files = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    $('qsDrop').hidden = !('ondrop' in box) || !matchMedia('(pointer: fine)').matches;
    box.addEventListener('dragover', e => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; box.classList.add('q-dropping'); });
    box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) box.classList.remove('q-dropping'); });
    box.addEventListener('drop', e => { if (!files(e)) return; e.preventDefault(); box.classList.remove('q-dropping'); this.loadFile(e.dataTransfer.files[0]); });
    for (const [p, box2, t] of [['qp', $('trFields'), 'profile'], ['qj', $('jFields'), 'journal']]) {
      box2.addEventListener('change', e => { const c = Questions.active(); if (c && e.target.name) { this.pnsAlone(p, e.target); QForm.showIf(p, c.of(t), true); } });
    }
  },
  // "Prefer not to say" stands alone in a multiple choice: ticking it clears the others, and
  // ticking another clears it, so the form always shows what will be saved.
  pnsAlone(p, inp) {
    if (inp.type !== 'checkbox' || !inp.checked) return;
    if (inp.name.endsWith('-pns')) return;
    const all = [...document.querySelectorAll(`input[name="${inp.name}"]`)];
    for (const o of all) if (o !== inp && (inp.value === 'pns' || o.value === 'pns')) o.checked = false;
  }
};
