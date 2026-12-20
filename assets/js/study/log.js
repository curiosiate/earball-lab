/* The study log: one row per trial, kept with the profile, exported and imported as CSV. */

import { Answers } from '../answers.js';
import { FILE_PREFIX, Profiles, profileSlug } from '../profiles.js';
import { Questions } from '../questionnaire.js';
import { MODE_NAMES } from '../scanner.js';
import { csvCell, readFile, saveFile } from '../util.js';
import { MOTION_NAMES, TASK_NAMES } from './names.js';
import { Progress } from './progress.js';
import { Study } from './tasks.js';
import { Announce } from '../ui/announce.js';

/* One row per trial, kept in this browser, exported and imported as CSV. The column
   names are the CSV header; a session is one page load that ran at least one block. */
export const StudyLog = {
  MAX: 20000,
  COLS: ['time', 'session', 'block', 'trial', 'task', 'mode', 'mode_choice', 'motion', 'recording', 'auto_speed_deg_s',
    'sweeps', 'time_limit_s', 'target', 'answer', 'error_deg', 'signed_error_deg', 'correct', 'rt_ms', 'timed_out',
    'scan_time_s', 'resolution', 'field_width_pct', 'source', 'engine', 'split', 'split_choice',
    'fallback', 'gentle', 'change_kind', 'change_answer', 'sdt',
    'motion_layer', 'motion_layer_choice', 'fovea', 'fovea_choice', 'edges', 'edges_choice', 'split_pattern',
    // Added for reanalysis: the order and its seed, the stimulus, the timing and the listening checks.
    'practice', 'seed', 'trial_index', 'start_heading_deg', 'target_az_deg', 'probe_az_deg', 'probe_moved_to_deg', 'probe_present',
    'ball_dir', 'level_deg', 'stair_reversals', 'freq_lo_hz', 'freq_hi_hz', 'col_time_ms', 'sweep_s', 'raw_px_s', 'pitch_limit_rows',
    'onset_audio_s', 'onset_method', 'out_latency_ms', 'base_latency_ms', 'sample_rate', 'rt_onset_ms', 'listen_ms', 'trial_ms',
    'volume_pct', 'hp_check', 'hp_check_correct', 'hp_check_time', 'stereo_check', 'stereo_check_time', 'comfort_volume_pct',
    'session_min', 'yoked_from', 'plan_id', 'plan_step',
    // The self-motion source (room, gyro, picture or none) and the crop in percent, x;y;w;h.
    'motion_estimate', 'crop_pct'],
  NUM: ['session', 'block', 'trial', 'auto_speed_deg_s', 'sweeps', 'time_limit_s', 'error_deg', 'signed_error_deg', 'rt_ms', 'scan_time_s', 'field_width_pct',
    'seed', 'trial_index', 'start_heading_deg', 'target_az_deg', 'probe_az_deg', 'probe_moved_to_deg', 'ball_dir', 'level_deg', 'stair_reversals',
    'freq_lo_hz', 'freq_hi_hz', 'col_time_ms', 'sweep_s', 'raw_px_s', 'pitch_limit_rows', 'onset_audio_s', 'out_latency_ms', 'base_latency_ms',
    'sample_rate', 'rt_onset_ms', 'listen_ms', 'trial_ms', 'volume_pct', 'hp_check_correct', 'comfort_volume_pct', 'session_min', 'plan_step'],
  BOOL: ['correct', 'timed_out', 'split', 'fallback', 'gentle', 'motion_layer', 'edges', 'practice', 'probe_present'],
  load() { return Profiles.getBig('study'); },
  store(a) { return Profiles.setBig('study', a.slice(-this.MAX)); },
  ok(r) {
    return !isNaN(Date.parse(r.time)) && TASK_NAMES[r.task] && MODE_NAMES[r.mode] && MOTION_NAMES[r.motion] && r.session >= 1 &&
      this.NUM.every(k => r[k] == null || Number.isFinite(r[k]));
  },
  // A row from a profile file: only the known columns, with plain values, and a valid row.
  clean(r0) {
    if (!r0 || typeof r0 !== 'object') return null;
    const r = {};
    for (const k of this.COLS) r[k] = r0[k] != null && typeof r0[k] !== 'object' ? r0[k] : null;
    for (const k of this.NUM) r[k] = r[k] == null || r[k] === '' ? null : Number(r[k]);
    for (const k of this.BOOL) r[k] = r[k] === true || r[k] === 'true' ? true : r[k] === false || r[k] === 'false' ? false : null;
    return this.ok(r) ? r : null;
  },
  add(row) { const a = this.load(); a.push(row); this.store(a); },
  nextSession() { return this.load().reduce((m, r) => Math.max(m, +r.session || 0), 0) + 1; },
  nextBlock(session) { return this.load().filter(r => r.session === session).reduce((m, r) => Math.max(m, +r.block || 0), 0) + 1; },
  /* A download adds one column per question about you, q_<id>: the questions in use, then any
     other question with an answer on record. Each holds the answer in force on the trial's date. */
  csv() {
    const hist = Answers.load(), ids = Questions.ids('profile', Answers.answeredIds(hist));
    const rows = this.load().map(r => {
      const at = Answers.at(r.time, hist);
      return this.COLS.map(c => csvCell(r[c])).concat(ids.map(id => csvCell(Questions.code(at.get(id))))).join(',');
    });
    return [this.COLS.concat(ids.map(id => 'q_' + id)).join(',')].concat(rows).join('\r\n') + '\r\n';
  },
  // A small CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes.
  parseCsv(text) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.length > 1 || r[0] !== '');
  },
  fromCsv(text) {
    const rows = this.parseCsv(text.replace(/^﻿/, ''));
    if (!rows.length) return { rows: [], bad: 0 };
    const head = rows[0].map(s => s.trim()), out = []; let bad = 0;
    if (!head.includes('task') || !head.includes('time')) return { rows: [], bad: rows.length };
    for (const cells of rows.slice(1)) {
      const r = {};
      head.forEach((k, i) => { if (this.COLS.includes(k)) r[k] = cells[i] == null ? '' : cells[i]; });
      for (const k of this.NUM) r[k] = r[k] === '' || r[k] == null ? null : Number(r[k]);
      for (const k of this.BOOL) r[k] = r[k] === 'true' ? true : r[k] === 'false' ? false : null;
      if (this.ok(r)) out.push(r); else bad++;
    }
    return { rows: out, bad };
  },
  key: r => [r.time, r.session, r.block, r.trial, r.task, r.mode, r.motion].join('|'),
  // Adds the file's rows to the log, skipping any row already there.
  importText(text) {
    const { rows, bad } = this.fromCsv(text), a = this.load(), seen = new Set(a.map(this.key));
    let added = 0, dup = 0;
    for (const r of rows) { if (seen.has(this.key(r))) { dup++; continue; } seen.add(this.key(r)); a.push(r); added++; }
    a.sort((x, y) => Date.parse(x.time) - Date.parse(y.time));
    if (added) this.store(a);
    return { added, dup, bad };
  },
  async importFile(input) {
    const text = await readFile(input); input.value = '';
    if (text == null) return;
    const r = this.importText(text);
    Progress.render();
    Announce.say(r.added || r.dup ? `Imported ${r.added} trial${r.added === 1 ? '' : 's'}${r.dup ? `, skipped ${r.dup} already in the log` : ''}${r.bad ? `, ${r.bad} rows could not be read` : ''}.`
      : 'No study trials could be read from that file.', 'progress', true);
  },
  download() {
    saveFile(`${FILE_PREFIX}-study-${profileSlug()}.csv`, this.csv(), 'text/csv');
    Announce.say(`Downloading ${this.load().length} study trials as a CSV file.`, 'progress', true);
  },
  reset() {
    const n = this.load().length;
    if (!n) { Announce.say('The study log is already empty.', 'progress', true); return; }
    if (!confirm(`Delete all ${n} study trials of the profile "${Profiles.active().name}"? Download the CSV first if you want a copy. Your recordings are kept.`)) return;
    this.store([]); Study.session = 0; Progress.render();
    Announce.say('Study log reset.', 'progress', true);
  }
};
