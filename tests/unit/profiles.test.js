/* Profiles: the first run, export, import (replace and merge) back to the same records, and
   files that are damaged or meant to abuse the page. Runs against the real controls of
   index.html, so a setting is checked against its own range and menu. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from '../helpers/fake-dom.js';

const { store } = installDom();
const { Profiles, Store, PROFILE_FORMAT, PROFILE_SCHEMA } = await import('../../assets/js/profiles.js');
const { StudyLog } = await import('../../assets/js/study/log.js');

const studyRow = extra => {
  const r = Object.fromEntries(StudyLog.COLS.map(c => [c, null]));
  return { ...r, time: '2026-12-01T10:00:00.000Z', session: 1, block: 1, trial: 1, task: 'locate', mode: 'live', mode_choice: 'live', motion: 'active',
    target: 'pole', answer: '5', error_deg: 5, signed_error_deg: 5, correct: null, rt_ms: 2100, timed_out: false, split: false, practice: false, seed: 77, ...extra };
};
const trial = extra => ({ session: '2026-12-01T09:00:00.000Z', time: '2026-12-01T09:01:00.000Z', truth: 'live', guess: 'frame', correct: false, scanT: 1, res: '64x64', ...extra });
const rec = { id: 'r1', name: 'Turn 1', created: '2026-12-01T09:00:00.000Z', start: 10, dur: 90, samples: [[0, 0], [30, 120], [90, 300]] };

Profiles.init();
const first = Profiles.active();

test('the first run makes one empty profile named Default, kept under earball:profiles', () => {
  assert.equal(Store.kind, 'local');
  assert.equal(Profiles.idx.list.length, 1);
  assert.equal(first.name, 'Default');
  const idx = JSON.parse(store.get('earball:profiles'));
  assert.deepEqual(Object.keys(idx), ['schemaVersion', 'active', 'list']);
  assert.equal(idx.schemaVersion, 1);
  assert.equal(store.get(`earball:p:${first.id}:settings`), '{}');
});

test('export holds every control, the extras and every record, in the documented format', () => {
  Object.assign(Profiles.cur, { scanT: '0.5', res: '128x64', split: true, modeLive: true, modeFrame: false, theme: 'dark', gyroBias: 0.4, openGroups: ['grpScan'] });
  Profiles.saveCur();
  Profiles.setBig('study', [studyRow(), studyRow({ trial: 2, time: '2026-12-01T10:00:05.000Z', error_deg: 12, signed_error_deg: -12 })]);
  Profiles.setBig('trials', [trial()]);
  Profiles.setBig('recs', [rec]);
  const obj = Profiles.exportObj([first.id]);
  assert.equal(obj.format, PROFILE_FORMAT); assert.equal(obj.format, 'earball-lab-profiles');
  assert.equal(obj.schemaVersion, PROFILE_SCHEMA);
  assert.ok(!isNaN(Date.parse(obj.exported)));
  const p = obj.profiles[0];
  assert.deepEqual(Object.keys(p), ['id', 'name', 'created', 'settings', 'trials', 'studyLog', 'recordings', 'questionnaire', 'questionnaires', 'answers', 'journal', 'yokes']);
  assert.equal(p.settings.scanT, '0.5');
  assert.equal(p.settings.vol, '60', 'a control never changed is exported at its starting value');
  assert.equal(p.settings.modeChord, false);
  assert.equal(p.settings.theme, 'dark');
  assert.equal(p.studyLog.length, 2); assert.equal(p.trials.length, 1); assert.deepEqual(p.recordings, [rec]);
});

test('replace, then merge: the same profile comes back, and nothing is counted twice', () => {
  const text = JSON.stringify(Profiles.exportObj([first.id]));
  const r = Profiles.importText(text, 'replace');
  assert.equal(r.error, undefined);
  assert.deepEqual(r.added, ['Default']);
  assert.equal(Profiles.idx.list.length, 1);
  assert.equal(Profiles.idx.active, first.id, 'the id is kept');
  const back = Profiles.readSettings(first.id);
  assert.equal(back.scanT, '0.5'); assert.equal(back.res, '128x64'); assert.equal(back.split, true); assert.equal(back.gyroBias, 0.4);
  assert.deepEqual(back.openGroups, ['grpScan']);
  assert.equal(Profiles.getBig('study').length, 2);
  assert.deepEqual(Profiles.getBig('recs'), [rec]);
  assert.match(Profiles.reportWords(r), /^Replaced all profiles with 1 profile from the file: Default\. Now using Default\.$/);
  // Merging the same file again adds nothing.
  const m = Profiles.importText(text, 'merge');
  assert.equal(m.merged[0].dup, 4);
  assert.match(Profiles.reportWords(m), /Merged into Default: nothing new, 4 records already there; its settings were kept\./);
  // A new study row in the file is added; a profile with a new id becomes a second profile.
  const obj = JSON.parse(text);
  obj.profiles[0].studyLog.push(studyRow({ trial: 3, time: '2026-12-01T10:00:09.000Z' }));
  obj.profiles.push({ ...obj.profiles[0], id: 'pOther', name: 'Default' });
  const m2 = Profiles.importText(JSON.stringify(obj), 'merge');
  assert.equal(m2.merged[0].study, 1);
  assert.deepEqual(m2.added, ['Default 2'], 'a name already taken gets a number');
  assert.equal(Profiles.getBig('study').length, 3);
  assert.equal(Profiles.getBig('study', 'pOther').length, 3);
});

test('a damaged or hostile file imports nothing, or only what can be read', () => {
  const n = Profiles.idx.list.length;
  assert.match(Profiles.importText('{ nope', 'merge').error, /not JSON/);
  assert.match(Profiles.importText('{"format":"other","profiles":[]}', 'merge').error, /not a profiles file/);
  assert.match(Profiles.importText(JSON.stringify({ format: PROFILE_FORMAT, schemaVersion: 2, profiles: [] }), 'merge').error, /newer version of the lab \(schema 2; this page reads 1\)/);
  assert.match(Profiles.importText(JSON.stringify({ format: PROFILE_FORMAT, profiles: [] }), 'merge').error, /no valid schemaVersion/);
  assert.match(Profiles.importText(JSON.stringify({ format: PROFILE_FORMAT, schemaVersion: 1, profiles: [{ name: '' }, 7] }), 'merge').error, /No profile/);
  assert.equal(Profiles.idx.list.length, n);

  const hostile = `{ "format": "${PROFILE_FORMAT}", "schemaVersion": 1, "profiles": [ {
    "id": "../../etc", "name": "Mallory${'y'.repeat(90)}", "__proto__": { "polluted": 1 },
    "settings": { "__proto__": { "polluted": 2 }, "constructor": 1, "scanT": "999", "vol": "-5", "res": "<script>", "split": "yes",
      "fieldMode": "narrow", "theme": "neon", "gyroBias": 1e9, "openGroups": ["grpScan", "body"], "activeQuestionnaire": "x@1; drop",
      "studyPlan": { "id": "p", "factor": "mode", "rows": [["frame", "rm -rf"]], "step": 0 }, "notAControl": 3 },
    "trials": [ { "truth": "live", "guess": "frame", "time": "2026-12-01T09:00:00Z", "session": "s", "extra": { "x": 1 } }, { "truth": "eval", "guess": "x" } ],
    "studyLog": [ { "time": "yesterday" } ],
    "recordings": [ { "id": "r9", "samples": [[0, 0], ["a", 1]] } ],
    "answers": [ { "time": "2026-12-01T10:00:00Z", "q": "constructor", "value": "x" }, { "time": "2026-12-01T10:00:00Z", "q": "music", "value": "some" } ],
    "journal": [ { "id": "j1", "time": "2026-12-01T10:00:00Z", "text": "fine", "answers": { "toString": { "value": 1 } } } ],
    "questionnaires": [ { "format": "earball-questionnaire" } ]
  } ] }`;
  const r = Profiles.importText(hostile, 'merge');
  assert.equal(r.error, undefined);
  assert.equal({}.polluted, undefined, 'nothing reached Object.prototype');
  const p = Profiles.idx.list.find(x => x.name.startsWith('Mallory'));
  assert.equal(p.name.length, 40, 'the name is cut to 40 characters');
  assert.match(p.id, /^p[a-z0-9]+$/, 'an id that is not a plain word gets a new one');
  const s = Profiles.readSettings(p.id);
  assert.equal(s.scanT, '2', 'numbers are held to the control\'s range');
  assert.equal(s.vol, '0');
  assert.equal(s.fieldMode, 'narrow');
  assert.deepEqual(s.openGroups, ['grpScan']);
  for (const k of ['res', 'split', 'theme', 'gyroBias', 'activeQuestionnaire', 'studyPlan', 'notAControl', 'constructor']) assert.ok(!Object.prototype.hasOwnProperty.call(s, k), k);
  assert.equal(Object.getPrototypeOf(s), Object.prototype);
  assert.deepEqual(r.rep, { badProfiles: 0, badSettings: 9, badRecords: 5 });
  const trials = Profiles.getBig('trials', p.id);
  assert.equal(trials.length, 1); assert.equal(trials[0].extra, undefined, 'only plain values are kept');
  assert.equal(Profiles.getBig('study', p.id).length, 0);
  assert.equal(Profiles.getBig('answers', p.id).length, 1);
  assert.deepEqual(Profiles.getBig('journal', p.id)[0].answers, {});
  assert.match(Profiles.reportWords(r), /Left out because they could not be read: 9 settings, 5 records\./);
});
