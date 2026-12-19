/* The first-run hint, shown once per profile until it is hidden. */

import { Profiles } from '../profiles.js';
import { $ } from '../util.js';
import { Announce } from './announce.js';

/* Shown until it is hidden, once per profile (introSeen). Hidden by its button (mouse, Enter,
   Space, screen reader) or Escape while focus is in it; "Show the intro again" brings it
   back. Focus goes to Start sound when it was in the hint, and to the hint's heading when
   it comes back. */
export const FirstRun = {
  apply() { $('firstRun').hidden = Profiles.cur.introSeen === true; },
  hide() {
    const box = $('firstRun'), had = box.contains(document.activeElement) || document.activeElement === document.body;
    Profiles.setExtra('introSeen', true); box.hidden = true;
    if (had) $('startBtn').focus();
    Announce.say('Intro hidden for this profile. To see it again, use Show the intro again, in the keyboard shortcuts list or under Data and profiles.', 'intro', true);
  },
  show() {
    Profiles.setExtra('introSeen', false); $('firstRun').hidden = false; $('firstRunH').focus();
    Announce.say('Intro shown again, at the top of the lab.', 'intro', true);
  },
  init() {
    this.apply();
    $('firstRunClose').addEventListener('click', () => this.hide());
    $('firstRun').addEventListener('keydown', e => { if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); this.hide(); } });
    for (const id of ['introAgain', 'introAgain2']) $(id).addEventListener('click', () => this.show());
  }
};
