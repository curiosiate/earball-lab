/* The keyboard: letter shortcuts, the arrow keys that turn, and the keys that answer a
   study trial or a listening check. */

import { Blind } from '../blind.js';
import { soundCheck } from '../engine.js';
import { Journal } from '../journal.js';
import { Motion } from '../motion.js';
import { Profiles } from '../profiles.js';
import { Recs } from '../recordings.js';
import { $ } from '../util.js';
import { Checks } from '../study/checks.js';
import { Study } from '../study/tasks.js';
import { cycleSplitPattern, faceThePole, singleStream, toggleAnchor, toggleCheck, toggleChord, toggleGentle, toggleManual, toggleMode, toggleMotionLayer, toggleSide, toggleSound, toggleSplit } from './actions.js';
import { Announce } from './announce.js';
import { describe } from './describe.js';
import { view } from './view.js';

/* Keys. Plain letters only, never with Ctrl, Alt or Command, and never while typing
   in a field, so screen-reader and browser shortcuts keep working. */
export let userTurnAt = 0;
/* Typing: a text, number or other typed box, a slider, a menu or an editable area, where keys
   belong to the field. Tick boxes, radio buttons and buttons are not typing, so the letter
   shortcuts work there too (they used to be blocked on tick boxes and radio buttons, such as
   the mode buttons and the Split box); only the arrows stay with a radio group. */
const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=file]),select,textarea,[contenteditable="true"]';
const inField = t => !!(t.closest && t.closest(TYPING));
// Listens for the keys on the window.
export function wireShortcuts() {
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (inField(e.target)) return;
    if (e.target.type === 'radio' && /^Arrow/.test(e.key)) return;
    // The study's "Turn to answer" control turns the view just as the view itself does.
    const onView = e.target === view || e.target === $('answerTurn'), k = e.key;
    if (k === 'Enter' && onView && Study.canFace()) { Study.confirmFace(); e.preventDefault(); return; }
    if (k === 'ArrowLeft') { Motion.keys.l = 1; userTurnAt = performance.now(); e.preventDefault(); return; }
    if (k === 'ArrowRight') { Motion.keys.r = 1; userTurnAt = performance.now(); e.preventDefault(); return; }
    if (onView && (k === 'ArrowUp' || k === 'ArrowDown' || k === 'PageUp' || k === 'PageDown')) {
      // Slider convention: up and Page Up raise the value, which here turns right.
      const big = k === 'PageUp' || k === 'PageDown', up = k === 'ArrowUp' || k === 'PageUp';
      Motion.turnBy((up ? 1 : -1) * (big ? 45 : 15)); userTurnAt = performance.now(); e.preventDefault(); return;
    }
    if (onView && k === 'Home') { faceThePole(); e.preventDefault(); return; }
    if (e.repeat) return;
    if (/^[1-9]$/.test(k) && (Checks.numberKey(+k) || Study.numberKey(+k))) { e.preventDefault(); return; }
    switch (k === '?' ? '?' : k.toLowerCase()) {
      case 's': toggleSound(); break;
      case 'd': describe(); break;
      case 't': soundCheck(); break;
      case 'm': toggleMode(); break;
      case 'b': Blind.start(); break;
      case 'f': Blind.guess('frame'); break;
      case 'l': Blind.guess('live'); break;
      case 'a': Blind.guess('anchor'); break;
      case 'w': toggleAnchor(); break;
      case 'v': toggleManual(); break;
      case 'g': Blind.guess('manual'); break;
      case 'r': toggleCheck('restartTurn', 'Restart on turn on.', 'Restart on turn off.'); break;
      case 'e': toggleSide(); break;
      case 'z': Motion.zeroDrift(); break;
      case 'c': Recs.toggle(); break;
      case 'p': Recs.play(); break;
      case 'n': Study.next(); break;
      case 'q': Study.repeat(); break;
      case 'h': toggleSplit(); break;
      case 'o': cycleSplitPattern(); break;
      case 'x': singleStream(); break;
      case 'y': toggleGentle(); break;
      case 'k': toggleChord(); break;
      case 'i': toggleMotionLayer(); break;
      case 'j': Journal.open(); break;
      case 'u': $('profileSel').focus(); Announce.say(`Profile menu. In use: ${Profiles.active().name}. Choose one, then press Switch profile.`, 'profile', true); break;
      case '?': { const box = $('keysBox'); box.open = !box.open; if (box.open) box.querySelector('summary').focus(); break; }
      default: return;
    }
    e.preventDefault();
  });
  addEventListener('keyup', e => {
    if (e.key === 'ArrowLeft') Motion.keys.l = 0;
    else if (e.key === 'ArrowRight') Motion.keys.r = 0;
  });
  addEventListener('blur', () => { Motion.keys.l = Motion.keys.r = 0; });
}
