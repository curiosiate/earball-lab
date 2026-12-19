/* Applying a profile to the page, and the controls that switch, make, rename, copy, delete,
   export and import profiles. */

import { Answers } from '../answers.js';
import { Blind, History } from '../blind.js';
import { Engine, setVol } from '../engine.js';
import { Journal } from '../journal.js';
import { Drive, Motion } from '../motion.js';
import { applyPreset } from '../presets.js';
import { BIG_PARTS, FILE_PREFIX, Profiles, profileSlug, Settings } from '../profiles.js';
import { QuestionsUI } from '../questionnaire-ui.js';
import { Recs } from '../recordings.js';
import { Restart, Scanner } from '../scanner.js';
import { $, readFile, saveFile } from '../util.js';
import { Checks } from '../study/checks.js';
import { StudyLog } from '../study/log.js';
import { Plan } from '../study/plan.js';
import { Progress } from '../study/progress.js';
import { Study } from '../study/tasks.js';
import { updateSplitState } from './actions.js';
import { Announce, note } from './announce.js';
import { FirstRun } from './firstrun.js';
import { applyAdvanced, applyGroups, applyTheme, syncOutputs } from './settings.js';

/* Put the active profile in force: every control, the theme, the gyro drift correction,
   the advanced-settings choice, the open groups, and its own history, log and recordings. */
export function applyProfile() {
  // The question menu in the progress view is drawn from the profile's questions first, so
  // Settings.load can put back its choice.
  QuestionsUI.build();
  Settings.load();
  Motion.gyro.bias = Number.isFinite(+Profiles.cur.gyroBias) ? +Profiles.cur.gyroBias : 0;
  syncOutputs(); setVol(); Engine.route(); Restart.syncDir(); updateSplitState();
  applyAdvanced(false); applyGroups(); applyTheme(); FirstRun.apply();
  Blind.n = Blind.ok = 0; Study.session = 0; Study.offer = null; $('stJournalBtn').hidden = true; Scanner.last = '';
  if (Journal.editing) { Journal.editing = null; Journal.setForm(null); $('jCancel').hidden = true; $('jSave').textContent = 'Save note'; }
  History.render(); Recs.render(); Answers.render();
  { const text = $('jText').value; Journal.setForm(null); $('jText').value = text; }
  Journal.render(); Progress.syncTraitMenu(); Progress.render(); Checks.render(); Plan.render();
  ProfileUI.render();
}
// The profile controls: the menu, and making, renaming, copying, deleting, exporting and importing.
export const ProfileUI = {
  render() {
    const sel = $('profileSel'); sel.textContent = '';
    for (const p of Profiles.idx.list) {
      const o = document.createElement('option'); o.value = p.id;
      o.textContent = p.id === Profiles.idx.active ? `${p.name} (in use)` : p.name;
      sel.append(o);
    }
    sel.value = Profiles.idx.active;
    $('profActive').textContent = Profiles.active().name;
    $('profDelete').disabled = Profiles.idx.list.length < 2;
  },
  msg(t) { note('profMsg', t, 'profile'); },
  name() { return $('profName').value.trim().slice(0, 40); },
  // Anything under way belongs to the profile it began in, so finish it first.
  ready() {
    if (Study.running) { this.msg('Stop the study block first: it is recorded in the profile in use.'); return false; }
    if (Recs.cur) Recs.stop();
    if (Drive.kind === 'replay') { Drive.stop(); $('recPlay').textContent = 'Replay'; }
    if (Scanner.blind) { Scanner.blind = false; Scanner.blindSplit = null; Blind.show(false); }
    return true;
  },
  switchTo(id) {
    if (!Profiles.idx.list.some(p => p.id === id)) return;
    if (id === Profiles.idx.active) { Announce.say(`Already using the profile ${Profiles.active().name}.`, 'profile', true); return; }
    if (!this.ready()) return;
    Profiles.idx.active = id; Profiles.saveIndex();
    Profiles.cur = Profiles.readSettings(id);
    applyProfile();
    const n = { t: History.load().length, s: StudyLog.load().length, r: Recs.load().length };
    this.msg(`Now using the profile ${Profiles.active().name}: its settings, ${n.t} blind trial${n.t === 1 ? '' : 's'}, ${n.s} study trial${n.s === 1 ? '' : 's'} and ${n.r} recording${n.r === 1 ? '' : 's'} are loaded.`);
  },
  create() {
    if (!this.ready()) return;
    const p = Profiles.add(this.name() || `Profile ${Profiles.idx.list.length + 1}`, {});
    $('profName').value = '';
    this.switchTo(p.id);
  },
  rename() {
    const name = this.name();
    if (!name) { this.msg('Type the new name first, in "Name for a new, renamed or copied profile".'); $('profName').focus(); return; }
    const a = Profiles.active(), old = a.name; a.name = Profiles.uniqueName(name, a.id); Profiles.saveIndex();
    $('profName').value = ''; this.render();
    this.msg(`Renamed the profile ${old} to ${a.name}.`);
  },
  duplicate() {
    if (!this.ready()) return;
    const a = Profiles.active();
    const data = {}; for (const part of BIG_PARTS) data[part] = Profiles.getBig(part);
    const p = Profiles.add(this.name() || `${a.name} copy`, JSON.parse(JSON.stringify(Profiles.cur)), data);
    $('profName').value = '';
    this.switchTo(p.id);
    this.msg(`Copied ${a.name} to a new profile, ${p.name}, with all its settings and records. Now using ${p.name}.`);
  },
  remove() {
    if (Profiles.idx.list.length < 2) { this.msg('This is the only profile, so it cannot be deleted. Create another first.'); return; }
    if (!this.ready()) return;
    const a = Profiles.active();
    const n = History.load().length + StudyLog.load().length + Recs.load().length;
    if (!confirm(`Delete the profile "${a.name}" with its settings and ${n} record${n === 1 ? '' : 's'} (blind trials, study trials and recordings)? Export it first if you want a copy. This cannot be undone.`)) return;
    Profiles.dropKeys(a.id);
    Profiles.idx.list = Profiles.idx.list.filter(p => p.id !== a.id);
    Profiles.idx.active = Profiles.idx.list[0].id; Profiles.saveIndex();
    Profiles.cur = Profiles.readSettings(Profiles.idx.active);
    applyProfile();
    this.msg(`Deleted the profile ${a.name}. Now using ${Profiles.active().name}.`);
    if ($('profDelete').disabled && document.activeElement === $('profDelete')) $('profName').focus();
  },
  exportIds(ids, label) {
    const obj = Profiles.exportObj(ids);
    saveFile(ids.length === 1 ? `${FILE_PREFIX}-profile-${profileSlug()}.json` : `${FILE_PREFIX}-profiles.json`, JSON.stringify(obj, null, 1), 'application/json');
    this.msg(`Downloading ${label} as a JSON file.`);
  },
  async importFile(input) {
    const text = await readFile(input); input.value = '';
    if (text == null) return;
    const how = $('importReplace').checked ? 'replace' : 'merge';
    if (how === 'replace' && !confirm('Replace all your profiles, with their settings and records, by the profiles in this file? Export them first if you want a copy.')) { this.msg('Import cancelled; nothing was changed.'); return; }
    if (!this.ready()) return;
    const r = Profiles.importText(text, how);
    if (r.error) { this.msg(r.error); return; }
    if (how === 'replace') { Profiles.cur = Profiles.readSettings(Profiles.idx.active); applyProfile(); }
    else { if (r.mergedActive) { History.render(); Recs.render(); QuestionsUI.refresh(); } this.render(); }
    this.msg(Profiles.reportWords(r));
  }
};
// The profile controls under Data and profiles, the strip's Switch profile, and Apply preset.
export function wireProfileControls() {
  $('profileSwitch').addEventListener('click', () => ProfileUI.switchTo($('profileSel').value));
  $('profNew').addEventListener('click', () => ProfileUI.create());
  $('profRename').addEventListener('click', () => ProfileUI.rename());
  $('profDup').addEventListener('click', () => ProfileUI.duplicate());
  $('profDelete').addEventListener('click', () => ProfileUI.remove());
  $('profExport').addEventListener('click', () => ProfileUI.exportIds([Profiles.idx.active], `the profile ${Profiles.active().name}`));
  $('profExportAll').addEventListener('click', () => ProfileUI.exportIds(Profiles.idx.list.map(p => p.id), `all ${Profiles.idx.list.length} profiles`));
  $('profImportBtn').addEventListener('click', () => $('profImport').click());
  $('profImport').addEventListener('change', e => ProfileUI.importFile(e.target));
  $('presetApply').addEventListener('click', () => applyPreset($('presetSel').value));
}
