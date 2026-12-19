/* The settings layout: each slider's shown value and value in words, the advanced
   settings, the theme and open sections kept with the profile, setting a control, keeping
   the turning thresholds apart, and the handler that saves every control as it changes. */

import { GENTLE_CEIL, gentleOn, setVol } from '../engine.js';
import { Journal } from '../journal.js';
import { Motion } from '../motion.js';
import { GROUP_IDS, Profiles, Settings } from '../profiles.js';
import { Restart, syncFieldMode } from '../scanner.js';
import { $ } from '../util.js';
import { Progress } from '../study/progress.js';
import { announceMotionLayer, announceSplit, applyGentle, updateSplitState } from './actions.js';
import { Announce } from './announce.js';

// Each slider's value in words, for screen readers (aria-valuetext).
const RANGE_WORDS = {
  scanT: v => `${(+v).toFixed(2)} seconds`,
  width: v => `${v} percent`, minWidth: v => `${v} percent`, fullSpeed: v => `${v} degrees per second`,
  autoSpeed: v => +v === 0 ? '0 degrees per second, still' : `${v > 0 ? 'plus' : 'minus'} ${Math.abs(v)} degrees per second ${v > 0 ? 'rightward' : 'leftward'}`,
  sweepAmp: v => `plus or minus ${v} degrees`, vol: v => gentleOn() && +v > GENTLE_CEIL ? `${v} percent, held at ${GENTLE_CEIL} percent by gentle sound` : `${v} percent`,
  ballSpeed: v => `${v} degrees per second, one turn of the room in ${(360 / v).toFixed(1)} seconds`,
  gyroDead: v => +v === 0 ? 'off, every reading moves the heading' : `${(+v).toFixed(1)} degrees per second`,
  gyroSmooth: v => +v === 0 ? 'off, no smoothing' : `${v} milliseconds`,
  gyroGain: v => `times ${(+v).toFixed(2)}`,
  turnOn: v => `${v} degrees per second`, turnOff: v => `${v} degrees per second`,
  restartGap: v => +v === 0 ? 'no gap' : `${v} milliseconds`,
  gamma: v => `power ${(+v).toFixed(1)}`,
  floor: v => `${(+v).toFixed(2)}, ${Math.round(v * 100)} percent of full brightness`,
  slicePos: v => +v === 50 ? '50 percent, the centre' : +v === 0 ? '0 percent, the left edge' : +v === 100 ? '100 percent, the right edge' : `${v} percent from the left`,
  sliceL: v => `${v} percent from the left`, sliceR: v => `${v} percent from the left`,
  splitSemi: v => `${v} semitone${+v === 1 ? '' : 's'} higher`,
  splitOv: v => +v === 0 ? 'none, the halves meet at the centre' : +v > 0 ? `overlap of ${v} percent of the field` : `gap of ${-v} percent of the field`,
  mlLevel: v => +v === 0 ? '0 percent, silent' : `${v} percent`, mlThresh: v => `${v} percent of full brightness`, edgeAmt: v => `${v} percent edges, ${100 - v} percent brightness`
};
// Each slider's value as shown beside it.
const fmt = {
  scanT: v => (+v).toFixed(2) + ' s', width: v => v + '%', minWidth: v => v + '%', fullSpeed: v => v + '°/s',
  autoSpeed: v => (v > 0 ? '+' : '') + v + '°/s', sweepAmp: v => '±' + v + '°', vol: v => gentleOn() && +v > GENTLE_CEIL ? `${v}% (held at ${GENTLE_CEIL}%)` : v + '%',
  ballSpeed: v => v + '°/s',
  gamma: v => (+v).toFixed(1), floor: v => (+v).toFixed(2),
  gyroDead: v => (+v).toFixed(1) + '°/s', gyroSmooth: v => v + ' ms', gyroGain: v => '×' + (+v).toFixed(2),
  turnOn: v => v + '°/s', turnOff: v => v + '°/s', restartGap: v => v + ' ms', slicePos: v => v + '%',
  sliceL: v => v + '%', sliceR: v => v + '%', splitSemi: v => '+' + v + ' st', splitOv: v => +v === 0 ? '0' : +v > 0 ? `+${v}% overlap` : `${-v}% gap`,
  mlLevel: v => v + '%', mlThresh: v => v + '%', edgeAmt: v => v + '%'
};
// Puts every slider's shown value and value in words in step with the slider.
export function syncOutputs() {
  for (const id in fmt) {
    const el = $(id), o = $(id + 'O');
    if (o) o.textContent = fmt[id](el.value);
    if (RANGE_WORDS[id]) el.setAttribute('aria-valuetext', RANGE_WORDS[id](el.value));
  }
}

// "Show advanced settings": the controls marked adv are shown only while it is ticked.
export function applyAdvanced(say) {
  const on = Settings.on('showAdv');
  $('main').classList.toggle('show-adv', on);
  if (say) Announce.say(on ? `Advanced settings shown: ${document.querySelectorAll('.adv').length} more groups of controls in the sections below.` : 'Advanced settings hidden.', 'adv', true);
}
// Puts the active profile's theme in force through the shared header's theme switch.
let applyingTheme = false;
export function applyTheme() {
  const t = Profiles.cur.theme || 'auto';
  applyingTheme = true;
  if (window.SiteTheme) SiteTheme.set(t);
  applyingTheme = false;
}
// The theme button lives in the shared header; whatever it chooses is kept with the profile.
export function watchTheme() {
  new MutationObserver(() => {
    if (applyingTheme || !Profiles.idx) return;
    const t = document.documentElement.dataset.theme;
    Profiles.setExtra('theme', t === 'dark' || t === 'light' ? t : 'auto');
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
// Opens the sections the active profile had open.
let applyingGroups = false;
export function applyGroups() {
  const open = Array.isArray(Profiles.cur.openGroups) ? Profiles.cur.openGroups : [];
  applyingGroups = true;
  for (const id of GROUP_IDS) $(id).open = open.includes(id);
  setTimeout(() => { applyingGroups = false; }, 0);
}
// Opening or closing a section is kept with the profile.
export function watchGroups() {
  for (const id of GROUP_IDS) $(id).addEventListener('toggle', () => {
    if (applyingGroups) return;
    Profiles.setExtra('openGroups', GROUP_IDS.filter(g => $(g).open));
  });
}
// Sets a control's value (or ticks it) and saves it with the profile.
export function setField(el, v) {
  if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!v; else el.value = String(v);
  Settings.save(el);
}

/* Keep "stop below" under "start above": moving one past the other pushes the other
   along (or holds "stop below" one under), and says so. */
function keepHysteresis(id) {
  const on = $('turnOn'), off = $('turnOff');
  if (+off.value < +on.value) return;
  if (id === 'turnOn') {
    setField(off, Math.max(+off.min, +on.value - 1));
    if (+off.value >= +on.value) setField(on, +off.value + 1);
    Announce.say(`Stop turning below lowered to ${off.value} degrees per second, to stay under start turning above.`, 'hysteresis');
  } else {
    setField(off, +on.value - 1);
    Announce.say(`Stop turning below is held at ${off.value} degrees per second, one under start turning above.`, 'hysteresis');
  }
}
// Saves a changed control and updates whatever follows from it.
const onField = e => {
  const id = e.target.id;
  if (id === 'turnOn' || id === 'turnOff') keepHysteresis(id);
  Settings.save(e.target); syncOutputs();
  if (id === 'vol') setVol();
  if (id === 'restartTurn' || id === 'startSide') Restart.syncDir();
  if (id === 'restartTurn' || id === 'fieldMode') syncFieldMode(id);
  if (id === 'gyroAxis') { Motion.gyro.bias = 0; Motion.gyro.got = false; Profiles.setExtra('gyroBias', 0); }
  if (id === 'showAdv') applyAdvanced(true);
  if (id === 'split' || id === 'splitPat') updateSplitState();
  if (id === 'split') announceSplit();
  if (id === 'mlayer' && e.type === 'change') announceMotionLayer();
  if (id === 'gentle' && e.type === 'change') applyGentle(true);
  if (id === 'progTrait') Progress.syncTraitMenu();
  if (id === 'progTrait' || id === 'progTraitVal') Progress.render();
  if (id === 'jOrder') Journal.render();
};
// Every control saves itself, and updates what depends on it, as it changes.
export function wireFields() {
  document.addEventListener('input', onField);
  document.addEventListener('change', onField);
}
