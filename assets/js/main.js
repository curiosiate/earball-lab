/* The lab's entry point: wires every control to its module, applies the active profile,
   loads the default questions and starts the main loop, in the order the page always has.
   With ?selftest in the address it also sets window.earballLabTest, the parts an automated
   check reads: the only global this script sets. */

import { Answers } from './answers.js';
import { Blind, History } from './blind.js';
import { Engine, soundCheck, watchVisibility } from './engine.js';
import { Heard } from './heard.js';
import { Edges, Imager, MotionLayer, PanoImager, PictureShift } from './imager.js';
import { Journal } from './journal.js';
import { FrameTime, startLoop } from './loop.js';
import { Drive, Motion, selfMotion, TurnState } from './motion.js';
import { applyPreset, PRESETS, resetSettings } from './presets.js';
import { Profiles, Store, StoreNote } from './profiles.js';
import { QForm, QuestionsUI } from './questionnaire-ui.js';
import { Questions } from './questionnaire.js';
import { Recs } from './recordings.js';
import { FOVEA, Restart, Scanner } from './scanner.js';
import { Scene } from './scene.js';
import { cropRect, screenUnsupported, Source } from './source.js';
import { spanText, Stats } from './stats.js';
import { ScanSynth } from './synth.js';
import { estimateShift } from './shift.js';
import { $, cap1 } from './util.js';
import { Checks } from './study/checks.js';
import { Design, seededRng } from './study/design.js';
import { StudyLog } from './study/log.js';
import { Plan } from './study/plan.js';
import { Progress, stairScore } from './study/progress.js';
import { Stair } from './study/staircase.js';
import { bootstrap, fitExp, hBin, Info, phiOf, sdtScores, zOf } from './study/statistics.js';
import { Study } from './study/tasks.js';
import { Throughput, TP_MIN } from './study/throughput.js';
import { Yokes } from './study/yokes.js';
import { announceMode, faceThePole, singleStream, toggleChord, toggleMotionLayer, toggleSound, turnButton } from './ui/actions.js';
import { describe } from './ui/describe.js';
import { FirstRun } from './ui/firstrun.js';
import { applyProfile, ProfileUI, wireProfileControls } from './ui/profiles.js';
import { applyCrop, watchGroups, watchTheme, wireFields } from './ui/settings.js';
import { wireShortcuts } from './ui/shortcuts.js';
import { wireView } from './ui/view.js';

// Settings that follow the page: the hidden tab, the shared theme button and the open sections.
watchVisibility();
watchTheme();
watchGroups();
wireProfileControls();

// The active profile, the questions, the room and the records it shows.
QuestionsUI.wire();
Profiles.init();
applyProfile();
// The default questions arrive from their file; until then the profile's own copy is shown.
QuestionsUI.shown = (Questions.active() || {}).quest;
Questions.loadDefault().then(() => { const c = Questions.active(); if (!c || c.quest !== QuestionsUI.shown) QuestionsUI.refresh(); else QuestionsUI.summary(); });
StoreNote.show();
Scene.build();
Heard.reset(64, 64);
Source.watchFrames();
Source.initScreen();
History.render();
FirstRun.init();

// Every control, the strip and the sections.
wireFields();
document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { if (r.checked) announceMode(); }));
document.querySelectorAll('input[name=src]').forEach(r => r.addEventListener('change', () => { if (r.checked) Source.set(r.value); }));
$('videoFile').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) Source.loadFile(f); });
$('screenBtn').addEventListener('click', () => Source.startScreen());
$('cropWhole').addEventListener('click', () => applyCrop('whole'));
$('cropCentre').addEventListener('click', () => applyCrop('centre'));
$('startBtn').addEventListener('click', toggleSound);
$('describeBtn').addEventListener('click', describe);
$('blindBtn').addEventListener('click', () => Blind.start());
$('guessFrame').addEventListener('click', () => Blind.guess('frame'));
$('guessLive').addEventListener('click', () => Blind.guess('live'));
$('guessAnchor').addEventListener('click', () => Blind.guess('anchor'));
$('guessManual').addEventListener('click', () => Blind.guess('manual'));
$('guessChord').addEventListener('click', () => Blind.guess('chord'));
$('zeroBtn').addEventListener('click', () => Motion.zeroDrift());
$('gyroBtn').addEventListener('click', e => Motion.toggleGyro(e.currentTarget));
$('resetBtn').addEventListener('click', faceThePole);
$('turnLeft').addEventListener('click', () => turnButton(-30));
$('turnRight').addEventListener('click', () => turnButton(30));
$('soundCheck').addEventListener('click', soundCheck);
$('resetSettings').addEventListener('click', resetSettings);
$('histCopy').addEventListener('click', () => History.copy());
$('histDownload').addEventListener('click', () => History.download());
$('histClear').addEventListener('click', () => History.clear());

// Study panel, recordings and progress.
$('blockForm').addEventListener('submit', e => { e.preventDefault(); Study.start(); });
$('stStop').addEventListener('click', () => Study.stop());
$('faceForm').addEventListener('submit', e => { e.preventDefault(); Study.confirmFace(); });
$('stLeft').addEventListener('click', () => Study.chooseDir(-1));
$('stRight').addEventListener('click', () => Study.chooseDir(1));
$('stNext').addEventListener('click', () => Study.next());
$('stRepeat').addEventListener('click', () => Study.repeat());
Scene.objs.forEach((o, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-outline-secondary';
  b.textContent = `${i + 1}: ${cap1(o.name)}`; b.addEventListener('click', () => Study.choose(o.name));
  $('stIdentList').append(b);
});
$('recBtn').addEventListener('click', () => Recs.toggle());
$('recPlay').addEventListener('click', () => Recs.play());
$('recRename').addEventListener('click', () => Recs.rename());
$('recDelete').addEventListener('click', () => Recs.remove());
$('recExport').addEventListener('click', () => Recs.exportOne());
$('recExportAll').addEventListener('click', () => Recs.exportAll());
$('recImportBtn').addEventListener('click', () => $('recImport').click());
$('recImport').addEventListener('change', e => Recs.importFile(e.target));
$('recSel').addEventListener('change', () => { const r = Recs.selected(); $('recName').value = r ? r.name : ''; });
$('progTask').addEventListener('change', () => Progress.render());
$('progMotion').addEventListener('change', () => Progress.render());
$('progSplit').addEventListener('change', () => Progress.render());
$('progFactor').addEventListener('change', () => Progress.render());
$('progSay').addEventListener('click', () => Progress.say());
// The chart is drawn at its shown width: redraw when it opens and when the window resizes.
$('progressBox').addEventListener('toggle', () => { if ($('progressBox').open) Progress.render(); });
let progResize = 0;
addEventListener('resize', () => { clearTimeout(progResize); progResize = setTimeout(() => { if ($('progressBox').open) Progress.render(); }, 200); });
$('logDownload').addEventListener('click', () => StudyLog.download());
$('logImportBtn').addEventListener('click', () => $('logImport').click());
$('logImport').addEventListener('change', e => StudyLog.importFile(e.target));
$('logReset').addEventListener('click', () => StudyLog.reset());
$('tpDownload').addEventListener('click', () => Throughput.download());
$('hpStart').addEventListener('click', () => Checks.start('hp'));
$('stereoStart').addEventListener('click', () => Checks.start('stereo'));
$('levelPlay').addEventListener('click', () => Checks.levelSample());
$('levelSave').addEventListener('click', () => Checks.saveLevel());
for (const b of document.querySelectorAll('#ckAnswer button')) b.addEventListener('click', () => Checks.answer(+b.dataset.ck));
$('planFactor').addEventListener('change', () => Plan.render());
$('planMake').addEventListener('click', () => Plan.make());
$('planNext').addEventListener('click', () => Plan.next());
$('planClear').addEventListener('click', () => Plan.clear());
for (const b of document.querySelectorAll('#stChangeBox button')) b.addEventListener('click', () => Study.chooseChange(b.dataset.change));
$('stJournalBtn').addEventListener('click', () => Journal.open());
$('singleBtn').addEventListener('click', singleStream);
$('trForm').addEventListener('submit', e => { e.preventDefault(); Answers.save(); });
$('trClear').addEventListener('click', () => Answers.clearAll());
$('jForm').addEventListener('submit', e => { e.preventDefault(); Journal.save(); });
$('jCancel').addEventListener('click', () => Journal.cancel());
$('jList').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  if (b.dataset.act === 'edit') Journal.edit(b.dataset.id); else Journal.remove(b.dataset.id);
});
$('jCsv').addEventListener('click', () => Journal.download('csv'));
$('jJson').addEventListener('click', () => Journal.download('json'));
Recs.render();
Progress.render();
Checks.render(); Plan.render();

wireView();
wireShortcuts();
startLoop();
// The lab has started: assets/site.js shows its "could not start" message only without this.
document.documentElement.dataset.labReady = 'true';

// For automated checks only: ?selftest exposes the parts a test needs to read.
if (/[?&]selftest\b/.test(location.search)) window.earballLabTest = { MotionLayer, Edges, FrameTime, FOVEA, PRESETS, toggleChord, toggleMotionLayer, Motion, Scanner, Stats, TurnState, Restart, Engine, Heard, Source, spanText, Recs, Drive, Study, StudyLog, PictureShift, estimateShift, selfMotion, cropRect, screenUnsupported, Progress, Scene, Imager, PanoImager, Blind, describe, Store, Profiles, ProfileUI, History, ScanSynth, applyPreset, Questions, Answers, QForm, QuestionsUI, Journal, sdtScores, zOf, FirstRun, singleStream,
  seededRng, Design, Info, bootstrap, fitExp, Stair, phiOf, hBin, Yokes, Checks, Plan, Throughput, stairScore, TP_MIN };
