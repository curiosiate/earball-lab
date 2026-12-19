/* The view canvas as a slider: dragging it turns, and its value text is the heading. */

import { Motion } from '../motion.js';
import { Source } from '../source.js';
import { $, FOV } from '../util.js';
import { Study } from '../study/tasks.js';
import { facingWords } from './describe.js';
import { userTurnAt } from './shortcuts.js';

// The view canvas.
export const view = $('view');
let dragX = null;
// Dragging the view turns it.
export function wireView() {
  view.addEventListener('pointerdown', e => { dragX = e.clientX; view.setPointerCapture(e.pointerId); view.style.cursor = 'grabbing'; });
  view.addEventListener('pointermove', e => {
    if (dragX == null) return;
    const dx = e.clientX - dragX; dragX = e.clientX;
    Motion.drag += -dx / view.clientWidth * FOV;
  });
  const endDrag = () => { dragX = null; view.style.cursor = ''; };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);
}
/* The view is a slider whose value is the heading. A focused slider is read out each
   time its value text changes, so while it has focus the text follows the user's own
   turning but otherwise changes at most every 5 s (auto-turn would chatter). */
let viewText = '', viewTextAt = 0;
// Keeps the view's slider value and text in step with the heading.
export function updateViewValue(now) {
  const deg = Study.hidesHeading() ? 0 : (Math.round(Motion.yaw / 5) * 5) % 360;
  const text = Study.hidesHeading() ? 'heading hidden during the study block' : `${deg} degrees${Source.kind === 'scene' ? facingWords(deg) : ''}`;
  if (text === viewText) return;
  if (document.activeElement === view && now - userTurnAt > 1500 && now - viewTextAt < 5000) return;
  viewText = text; viewTextAt = now;
  view.setAttribute('aria-valuenow', String(deg));
  view.setAttribute('aria-valuetext', text);
}
