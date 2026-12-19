/* Questionnaire validation: the default file, the limits, and input meant to break or abuse
   the page, which must be refused with a reason in words (or, where it is only text, kept as
   text and never treated as markup). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom } from '../helpers/fake-dom.js';

installDom();
const { Questions, Q_LIMITS, qIdOk } = await import('../../assets/js/questionnaire.js');
const { Answers } = await import('../../assets/js/answers.js');

const DEFAULT_TEXT = readFileSync(new URL('../../assets/questionnaires/default.json', import.meta.url), 'utf8');
const base = () => ({ format: 'earball-questionnaire', schemaVersion: 1, id: 'mine', title: 'Mine', version: '1', language: 'en',
  sections: [{ target: 'profile', title: 'Setup', questions: [
    { id: 'device', label: 'Device', type: 'single', options: [{ value: 'phone', label: 'Phone' }, { value: 'laptop', label: 'Laptop' }] },
    { id: 'rating', label: 'Rating', type: 'scale', min: 1, max: 5 }] }] });
const refused = (q, pattern) => { const r = Questions.validate(q); assert.equal(r.quest, undefined, 'it was accepted'); assert.match(r.error, pattern); };
const with_ = fn => { const q = base(); fn(q); return q; };

test('the default questionnaire is valid, and validation gives a clean copy', () => {
  const r = Questions.parse(DEFAULT_TEXT);
  assert.equal(r.error, undefined);
  assert.equal(r.quest.id, 'earball-default');
  assert.equal(r.quest.version, '1');
  assert.deepEqual(r.quest.sections.map(s => s.target), ['profile', 'profile', 'profile', 'journal', 'journal']);
  // Validating the clean copy again gives the same copy: it can be stored and exported as it is.
  assert.deepEqual(Questions.validate(JSON.parse(JSON.stringify(r.quest))).quest, r.quest);
  // A number version is kept as text; preferNotToSay defaults to true.
  const n = Questions.validate(with_(q => { q.version = 3; })).quest;
  assert.equal(n.version, '3');
  assert.equal(n.sections[0].questions[0].preferNotToSay, true);
});

test('the wrong kind of file is refused', () => {
  assert.match(Questions.parse('not json').error, /not valid JSON/);
  assert.match(Questions.parse(null).error, /could not be read/);
  refused([], /must be one JSON object/);
  refused(with_(q => { q.format = 'something-else'; }), /"format" must be "earball-questionnaire"/);
  refused(with_(q => { q.schemaVersion = 2; }), /schemaVersion 2/);
  refused(with_(q => { q.language = 'english please'; }), /language tag/);
  refused(with_(q => { q.version = '1 2'; }), /"version"/);
  refused(with_(q => { q.sections = []; }), /at least one/);
});

test('unknown fields, types and targets are refused, wherever they are', () => {
  refused(with_(q => { q.onload = 'x'; }), /field "onload"/);
  refused(with_(q => { q.sections[0].html = '<b>'; }), /field "html"/);
  refused(with_(q => { q.sections[0].questions[0].script = 'x'; }), /field "script"/);
  refused(with_(q => { q.sections[0].questions[0].options[0].style = 'x'; }), /field "style"/);
  refused(with_(q => { q.sections[0].questions[0].type = 'html'; }), /does not know/);
  refused(with_(q => { q.sections[0].target = 'server'; }), /must be "profile"/);
  refused(with_(q => { q.sections[0].questions[1].options = []; }), /field "options"/);
});

test('prototype keys cannot sneak in or pollute anything', () => {
  const text = DEFAULT_TEXT.replace('"format":', '"__proto__": { "polluted": true }, "format":');
  const r = Questions.parse(text);
  assert.match(r.error, /field "__proto__"/);
  assert.equal({}.polluted, undefined);
  for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(qIdOk(id), false, id);
    refused(with_(q => { q.sections[0].questions[0].id = id; }), /needs an "id"/);
  }
  // A stored answer or journal note under such a name is dropped on import.
  assert.equal(Answers.clean({ time: '2026-12-01T10:00:00Z', q: 'constructor', value: 'x' }), null);
  assert.equal(Answers.clean({ time: '2026-12-01T10:00:00Z', q: 'device', value: { $gt: '' } }), null);
});

test('control characters and direction overrides are refused; markup stays plain text', () => {
  refused(with_(q => { q.title = 'Evil‮txt.exe'; }), /direction override/);
  refused(with_(q => { q.sections[0].questions[0].label = 'Bell\u0007'; }), /control character/);
  refused(with_(q => { q.sections[0].title = 'Zero﻿width'; }), /control character or a direction override/);
  refused(with_(q => { q.sections[0].questions[0].options[0].label = 'a⁦b'; }), /direction override/);
  // Markup is only text: it is kept exactly, and the page draws every label with textContent.
  const tag = '<img src=x onerror="alert(1)"> & <script>alert(2)</script>';
  const ok = Questions.validate(with_(q => { q.sections[0].questions[0].label = tag; })).quest;
  assert.equal(ok.sections[0].questions[0].label, tag);
  for (const f of ['questionnaire-ui.js', 'answers.js', 'journal.js', 'questionnaire.js']) {
    const src = readFileSync(new URL(`../../assets/js/${f}`, import.meta.url), 'utf8');
    assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(src), `${f} never writes markup`);
  }
});

test('ids, values, ranges and references are checked', () => {
  refused(with_(q => { q.sections[0].questions[1].id = 'device'; }), /same id as an earlier question/);
  refused(with_(q => { q.sections[0].questions[0].options[1].value = 'phone'; }), /appears twice/);
  refused(with_(q => { q.sections[0].questions[0].options[0].value = 'pns'; }), /kept for "Prefer not to say"/);
  refused(with_(q => { q.sections[0].questions[0].options[0].value = 'Has Spaces'; }), /short lowercase code/);
  refused(with_(q => { q.sections[0].questions[1].max = 12; }), /12 points; a scale may have at most 11/);
  refused(with_(q => { Object.assign(q.sections[0].questions[1], { min: 1, max: 6, step: 2 }); }), /land exactly on "max"/);
  refused(with_(q => { q.sections[0].questions[1].max = 1; }), /"max" must be more than "min"/);
  refused(with_(q => { q.sections[0].questions.unshift({ id: 'early', label: 'Early', type: 'yesno', showIf: { question: 'device', equals: 'phone' } }); }), /earlier question/);
  refused(with_(q => { q.sections[0].questions.push({ id: 'late', label: 'Late', type: 'yesno', showIf: { question: 'device', equals: 'tablet' } }); }), /not an answer of "device"/);
  refused(with_(q => { q.sections[0].questions.push({ id: 'late', label: 'Late', type: 'text', defaultFrom: 'device' }); }), /only for journal questions/);
  refused(with_(q => { q.sections.push({ target: 'journal', title: 'J', questions: [{ id: 'j1', label: 'J1', type: 'yesno', defaultFrom: 'device' }] }); }), /same type/);
  refused(with_(q => { q.sections[0].questions.push({ id: 'n', label: 'N', type: 'number', min: 5, max: 5 }); }), /"max" must be more than "min"/);
  refused(with_(q => { q.sections[0].questions.push({ id: 't', label: 'T', type: 'text', maxLength: 100000 }); }), /whole number from 1 to 500/);
  // A valid follow-up question passes.
  const ok = Questions.validate(with_(q => { q.sections[0].questions.push({ id: 'late', label: 'Late', type: 'yesno', showIf: { question: 'device', equals: ['phone'] } }); }));
  assert.deepEqual(ok.quest.sections[0].questions[2].showIf, { question: 'device', equals: ['phone'] });
});

test('size limits: bytes, sections, questions, options and text lengths', () => {
  assert.match(Questions.parse(' '.repeat(Q_LIMITS.bytes + 1)).error, /at most 256 kilobytes/);
  refused(with_(q => { q.sections = Array.from({ length: 21 }, (_, i) => ({ target: 'profile', title: 'S' + i, questions: [{ id: 'q' + i, label: 'Q', type: 'yesno' }] })); }), /21 sections/);
  refused(with_(q => { q.sections = Array.from({ length: 3 }, (_, s) => ({ target: 'profile', title: 'S', questions: Array.from({ length: 70 }, (_, i) => ({ id: `q${s}_${i}`, label: 'Q', type: 'yesno' })) })); }), /more than 200 questions/);
  refused(with_(q => { q.sections[0].questions[0].options = Array.from({ length: 31 }, (_, i) => ({ value: 'v' + i, label: 'V' })); }), /31 options/);
  refused(with_(q => { q.sections[0].questions[0].label = 'x'.repeat(301); }), /301 characters long; the most allowed is 300/);
});

test('answers are made valid for their question, or refused', () => {
  const q = Questions.validate(with_(x => { x.sections[0].questions.push(
    { id: 'n', label: 'N', type: 'number', min: 0, max: 10 }, { id: 'm', label: 'M', type: 'multiple', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { id: 't', label: 'T', type: 'text', maxLength: 5 }, { id: 'd', label: 'D', type: 'date' }, { id: 'h', label: 'H', type: 'time' }); })).quest;
  const get = id => q.sections[0].questions.find(x => x.id === id);
  assert.equal(Questions.normValue(get('n'), '7,5'), 7.5);
  assert.equal(Questions.normValue(get('n'), '−3'), undefined);
  assert.equal(Questions.normValue(get('n'), '11'), undefined);
  assert.deepEqual(Questions.normValue(get('m'), ['b', 'a']), ['a', 'b']);
  assert.equal(Questions.normValue(get('m'), ['a', 'zzz']), undefined);
  assert.equal(Questions.normValue(get('t'), 'toolong'), undefined);
  assert.equal(Questions.normValue(get('t'), 'ok\u0000'), undefined);
  assert.equal(Questions.normValue(get('d'), '2026-02-30'), '2026-02-30', 'a calendar date the browser can read');
  assert.equal(Questions.normValue(get('d'), '2026-13-01'), undefined);
  assert.equal(Questions.normValue(get('h'), '24:00'), undefined);
  assert.equal(Questions.normValue(get('rating'), '3'), 3);
  assert.equal(Questions.normValue(get('rating'), '6'), undefined);
  assert.equal(Questions.normValue(get('device'), ''), null);
});
