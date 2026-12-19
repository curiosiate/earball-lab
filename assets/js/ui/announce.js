/* Screen-reader announcements: the one polite live region, rate-limited and keyed, and the
   status lines that are shown and announced together. */

import { $ } from '../util.js';

/* One polite live region. Messages are keyed so a newer message of the same kind
   replaces an older one still waiting, and at most one update goes out per GAP ms.
   Nothing per-frame ever comes through here; figures are spoken only on request. */
export const Announce = {
  el: $('announcer'), queue: new Map(), last: -1e9, timer: 0, GAP: 1200,
  say(text, key = text, now = false) {
    this.queue.delete(key); this.queue.set(key, text);
    if (now) { clearTimeout(this.timer); this.timer = 0; this.flush(); return; }
    if (this.timer) return;
    const wait = Math.max(0, this.last + this.GAP - performance.now());
    this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, wait);
  },
  flush() {
    if (!this.queue.size) return;
    const msg = [...this.queue.values()].slice(-3).join(' ');
    this.queue.clear(); this.last = performance.now();
    // Clearing first makes screen readers repeat a message identical to the last one.
    this.el.textContent = '';
    setTimeout(() => { this.el.textContent = msg; }, 50);
  }
};
// Shows a status line, without announcing it.
export function setMsg(id, t) { $(id).textContent = t; }
/* Show a status line and also announce it. */
export function note(id, t, key) { setMsg(id, t); Announce.say(t, key || id); }
