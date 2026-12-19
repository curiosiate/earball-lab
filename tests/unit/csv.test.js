/* The CSV formats: cells quoted and guarded against spreadsheet formulas, and the study log
   read back from its own download, column for column. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from '../helpers/fake-dom.js';

installDom();
const { csvCell } = await import('../../assets/js/util.js');
const { Profiles } = await import('../../assets/js/profiles.js');
const { StudyLog } = await import('../../assets/js/study/log.js');

test('cells: quoted when needed, formulas made harmless, numbers left alone', () => {
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(3.5), '3.5');
  assert.equal(csvCell(-4), '-4');
  assert.equal(csvCell('-4'), '-4');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell(true), 'true');
});

test('the study log CSV reads back to the same rows', () => {
  Profiles.init();
  const blank = Object.fromEntries(StudyLog.COLS.map(c => [c, null]));
  const rows = [
    { ...blank, time: '2026-12-01T10:00:00.000Z', session: 1, block: 1, trial: 1, task: 'change', mode: 'chord', mode_choice: 'blind', motion: 'replay',
      recording: 'Turn, "the long one"', target: 'appear', answer: 'changed', correct: true, rt_ms: 812, timed_out: false, split: true, split_choice: 'random',
      change_kind: 'appear', change_answer: 'appear', sdt: 'hit', practice: false, seed: 2147483647, probe_present: false, onset_method: 'audio clock, output timestamp' },
    { ...blank, time: '2026-12-01T10:00:09.000Z', session: 1, block: 1, trial: 2, task: 'threshold', mode: 'live', mode_choice: 'live', motion: 'still',
      target: 'left', answer: '', correct: null, timed_out: true, level_deg: 4.5, stair_reversals: 3, practice: true }
  ];
  StudyLog.store(rows);
  const csv = StudyLog.csv();
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(csv.split('\r\n')[0].split(',').slice(0, StudyLog.COLS.length).join(','), StudyLog.COLS.join(','));
  const back = StudyLog.fromCsv(csv);
  assert.equal(back.bad, 0);
  assert.equal(back.rows.length, 2);
  for (let i = 0; i < 2; i++) for (const c of StudyLog.COLS) {
    const want = rows[i][c] === '' ? null : rows[i][c];
    const got = back.rows[i][c] === '' ? null : back.rows[i][c];
    assert.deepEqual(got, want, `row ${i + 1}, ${c}`);
  }
  // Importing the same file adds nothing; a damaged row is counted, not kept.
  assert.deepEqual(StudyLog.importText(csv), { added: 0, dup: 2, bad: 0 });
  assert.deepEqual(StudyLog.importText(csv.replace('change,chord', 'change,nonsense')), { added: 0, dup: 1, bad: 1 });
});
