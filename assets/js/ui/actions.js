/* The actions behind the strip's buttons and the letter keys: sound on and off, the scan
   modes, split-ear streams and the single-stream fallback, the motion layer, gentle sound,
   restart options, facing the pole and the turn buttons, each with its announcement. */

import { Blind } from '../blind.js';
import { Engine, GENTLE_CEIL, GENTLE_SCAN, gentleOn, setVol } from '../engine.js';
import { Motion } from '../motion.js';
import { Profiles, Settings } from '../profiles.js';
import { MODE_NAMES, Restart, Scanner, splitHidden, syncFieldMode } from '../scanner.js';
import { Source } from '../source.js';
import { $ } from '../util.js';
import { Study } from '../study/tasks.js';
import { Announce, note } from './announce.js';
import { headingDeg, inViewWords, ML_STYLE_WORDS, PATTERN_WORDS } from './describe.js';
import { setField, syncOutputs } from './settings.js';

// Puts gentle sound in force or takes it off: the scan time, the volume and the limiter; say
// announces it.
export function applyGentle(say) {
  const on = gentleOn(), sc = $('scanT');
  if (on && +sc.value < GENTLE_SCAN) { Profiles.setExtra('gentleScanFrom', +sc.value); setField(sc, GENTLE_SCAN); }
  else if (!on && Profiles.cur.gentleScanFrom != null) {
    if (+sc.value === GENTLE_SCAN) setField(sc, Profiles.cur.gentleScanFrom);
    delete Profiles.cur.gentleScanFrom; Profiles.saveCur();
  }
  syncOutputs(); setVol(); Engine.route();
  if (say) Announce.say(on ? `Gentle sound on: volume held at ${GENTLE_CEIL} percent at most, soft limiter, scan at least ${GENTLE_SCAN} seconds, no click.` : 'Gentle sound off.', 'gentle', true);
}
// The mode buttons' ids by mode.
export const MODE_RADIO = { frame: 'modeFrame', live: 'modeLive', anchor: 'modeAnchor', manual: 'modeManual', chord: 'modeChord' };
/* The mode buttons are locked while a blind trial or a study block sets the mode. */
export function lockModeRadios() {
  const lock = Scanner.blind || Study.running;
  for (const id of Object.values(MODE_RADIO)) $(id).disabled = lock;
  // The split box is locked while a study block or a split-drawing blind trial sets it.
  $('split').disabled = Study.running || (Scanner.blind && Blind.withSplit);
}

/* X: split-ear streams off at once, from anywhere, also in the middle of a study trial or a
   blind trial that drew split. In a study block it holds for the rest of the block and is
   recorded on every trial it touched, never as a failure. */
export function singleStream() {
  if (Study.running) {
    if (Study.fallback || Study.split === false) { Announce.say('Already a single stream in this block.', 'split', true); return; }
    Study.fallback = true; Study.split = false; if (Study.trial) Study.trial.fallback = true;
    Scanner.push();
    Announce.say('Single stream: split-ear streams off now, for the rest of this block. It is recorded, not counted against you.', 'split', true);
    return;
  }
  if (Scanner.blind && Blind.withSplit) {
    if (Scanner.blindSplit === false && Blind.fallback) { Announce.say('Already a single stream.', 'split', true); return; }
    Scanner.blindSplit = false; Blind.fallback = true; Scanner.push();
    Announce.say('Single stream: split-ear streams off now. The mode stays hidden until you guess.', 'split', true);
    return;
  }
  const el = $('split');
  if (!el.checked) { Announce.say('Already a single stream: split-ear streams are off.', 'split', true); return; }
  el.checked = false; Settings.save(el); updateSplitState();
  Announce.say('Single stream: split-ear streams off now.', 'split', true);
}
// Y: gentle sound on or off.
export function toggleGentle() { const el = $('gentle'); el.checked = !el.checked; Settings.save(el); applyGentle(true); }
// Announces the scan mode after a change.
export function announceMode() {
  if (Scanner.blind) return;
  const name = MODE_NAMES[Scanner.mode()];
  const m = Scanner.mode();
  Announce.say(`${name[0].toUpperCase() + name.slice(1)} mode${m === 'manual' ? ', from now: your turning does the scanning' : m === 'chord' ? ', from now: the whole picture at once, no sweep' : ', from the next sweep'}.`, 'mode');
}
// S: the sound on or off.
export async function toggleSound() {
  const b = $('startBtn');
  try {
    if (Engine.running) {
      await Engine.stop(); b.textContent = 'Start sound'; b.classList.replace('btn-secondary', 'btn-primary');
      Announce.say('Sound off.', 'sound');
    } else {
      await Engine.start(); b.textContent = 'Stop sound'; b.classList.replace('btn-primary', 'btn-secondary');
      Announce.say(`Sound on, ${Scanner.blind ? 'mode hidden' : MODE_NAMES[Scanner.mode()] + ' mode'}.`, 'sound');
    }
  } catch (e) { note('blindMsg', 'Audio could not start in this browser.', 'sound'); }
}
// M: frame snapshot and live column in turn.
export function toggleMode() {
  if (Scanner.blind) { Announce.say('Mode is hidden during a blind trial.', 'mode'); return; }
  if (Study.running) { Announce.say('The study block sets the mode.', 'mode'); return; }
  // M keeps switching frame ↔ live; from world-anchored it goes to frame.
  const other = Scanner.mode() === 'frame' ? $('modeLive') : $('modeFrame');
  other.checked = true; Settings.save(other); announceMode();
}
// W: world-anchored on, or back to the mode used before it.
let preAnchorMode = 'frame';
export function toggleAnchor() {
  if (Scanner.blind) { Announce.say('Mode is hidden during a blind trial.', 'mode'); return; }
  if (Study.running) { Announce.say('The study block sets the mode.', 'mode'); return; }
  const cur = Scanner.mode();
  if (cur !== 'anchor') preAnchorMode = cur;
  const el = $(MODE_RADIO[cur === 'anchor' ? preAnchorMode : 'anchor']);
  el.checked = true; Settings.save(el); announceMode();
}
// V: manual (centre slice) on, or back to the mode used before it.
let preManualMode = 'frame';
export function toggleManual() {
  if (Scanner.blind) { Announce.say('Mode is hidden during a blind trial.', 'mode'); return; }
  if (Study.running) { Announce.say('The study block sets the mode.', 'mode'); return; }
  const cur = Scanner.mode();
  if (cur !== 'manual') preManualMode = cur;
  const el = $(MODE_RADIO[cur === 'manual' ? preManualMode : 'manual']);
  el.checked = true; Settings.save(el); announceMode();
}
// K: all at once on, or back to the mode used before it; in a blind trial that may play it, the guess.
let preChordMode = 'frame';
export function toggleChord() {
  if (Scanner.blind) { if (Blind.withChord) Blind.guess('chord'); else Announce.say('Mode is hidden during a blind trial.', 'mode'); return; }
  if (Study.running) { Announce.say('The study block sets the mode.', 'mode'); return; }
  const cur = Scanner.mode();
  if (cur !== 'chord') preChordMode = cur;
  const el = $(MODE_RADIO[cur === 'chord' ? preChordMode : 'chord']);
  el.checked = true; Settings.save(el); announceMode();
}
// I: the motion layer on or off.
export function toggleMotionLayer() {
  if (Study.running) { Announce.say('The study block sets the motion layer.', 'mlayer', true); return; }
  const el = $('mlayer'); el.checked = !el.checked; Settings.save(el); announceMotionLayer();
}
// Announces the motion layer's state and sound.
export function announceMotionLayer() {
  Announce.say($('mlayer').checked ? `Motion layer on: what moved beyond your own turning plays as ${ML_STYLE_WORDS[$('mlStyle').value]}${Settings.on('mlOnly') ? ', with the main sound off' : ''}.` : 'Motion layer off.', 'mlayer', true);
}
// H: split-ear streams on or off. O: the next sweep pattern.
export function toggleSplit() {
  if (splitHidden()) { Announce.say('Split-ear streams are hidden during this trial.', 'split', true); return; }
  if (Study.running) { Announce.say('The study block sets split-ear streams.', 'split', true); return; }
  const el = $('split'); el.checked = !el.checked; Settings.save(el); updateSplitState(); announceSplit();
}
// Announces split-ear streams on or off, unless split is hidden in this trial.
export function announceSplit() {
  if (splitHidden()) return;
  const pat = $('splitPat').value;
  Announce.say($('split').checked ? `Split-ear streams on, ${pat}, from now.` : 'Split-ear streams off, from now.', 'split', true);
}
// O: the next split pattern, and what it does.
export function cycleSplitPattern() {
  const el = $('splitPat'), order = ['outward', 'inward', 'parallel', 'alternate'];
  el.value = order[(order.indexOf(el.value === 'mirrored' ? 'outward' : el.value) + 1) % order.length]; Settings.save(el); updateSplitState();
  Announce.say(`Split pattern ${el.value === 'alternate' ? 'alternating' : el.value}: ${PATTERN_WORDS[el.value]}.${$('split').checked ? '' : ' Split-ear streams are off; press H to hear it.'}`, 'split', true);
}
// The split box's description says the pattern, so a screen reader hears it with the box.
export function updateSplitState() { $('splitState').textContent = `Pattern: ${$('splitPat').value}. Key H.`; }
// Ticks or unticks a box by key and says so (R: restart on a turn).
export function toggleCheck(id, onText, offText) {
  const el = $(id); el.checked = !el.checked; Settings.save(el);
  if (id === 'restartTurn') syncFieldMode(id);
  Announce.say(el.checked ? onText : offText, id, true);
}
// E: restarted sweeps from the left edge, or from the edge you turn toward.
export function toggleSide() {
  const el = $('startSide'); el.value = el.value === 'toward' ? 'left' : 'toward'; Settings.save(el); Restart.syncDir();
  Announce.say(el.value === 'toward' ? 'Sweeps restart from the edge you turn toward.' : 'Sweeps restart from the left edge.', 'startSide', true);
}
// Home, or Face the pole: heading 0, except during a study block.
export function faceThePole() {
  if (Study.running) { Announce.say('Face the pole is off during a study block: it would give the answer away.', 'heading', true); return; }
  Motion.reset(); Announce.say('Facing the pole, 0 degrees.', 'heading');
}
// The turn buttons: turn by deg (plus is right), then say the heading.
export function turnButton(deg) {
  Motion.turnBy(deg);
  if (Study.hidesHeading()) { setTimeout(() => Announce.say(`Turned ${Math.abs(deg)} degrees ${deg > 0 ? 'right' : 'left'}.`, 'heading'), Math.abs(deg) / Motion.STEP_RATE * 1000 + 150); return; }
  // Say where we ended up once the turn has finished.
  setTimeout(() => Announce.say(`Heading ${headingDeg()} degrees${Source.kind === 'scene' ? ', ' + inViewWords(Motion.yaw) : ''}.`, 'heading'),
    Math.abs(deg) / Motion.STEP_RATE * 1000 + 150);
}
