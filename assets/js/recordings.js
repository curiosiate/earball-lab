/* Turn recordings: your heading over time, recorded, named, replayed as a passive turn,
   exported and imported as JSON. */

import { Drive, Motion, unwrapTo } from './motion.js';
import { FILE_PREFIX, Profiles } from './profiles.js';
import { $, cap1, readFile, saveFile, secondsWords, wrap360 } from './util.js';
import { Study } from './study/tasks.js';
import { Yokes } from './study/yokes.js';
import { Announce, note } from './ui/announce.js';

/* A recording is your heading over time while you turn by any means: gyro, drag, keys or
   auto-turn. Samples are [milliseconds since the start, heading change since the start in
   hundredths of a degree], about 33 a second at most, for up to five minutes. They are
   kept in this browser's local storage and can be named, replayed, exported and deleted. */
export const Recs = {
  MAX_MS: 300000, GAP_MS: 30, cur: null,
  valid(r) {
    return !!r && typeof r.id === 'string' && Array.isArray(r.samples) && r.samples.length >= 2 &&
      r.samples.every(s => Array.isArray(s) && s.length === 2 && Number.isFinite(s[0]) && Number.isFinite(s[1]));
  },
  load() { return Profiles.getBig('recs').filter(r => this.valid(r)); },
  store(a) { return Profiles.setBig('recs', a); },
  get(id) { return id ? this.load().find(r => r.id === id) || null : null; },
  selected() { return this.get($('recSel').value); },
  toggle() { if (this.cur) this.stop(); else this.start(); },
  start() {
    this.cur = { t0: performance.now(), u0: Motion.uyaw, samples: [[0, 0]], last: 0 };
    $('recBtn').textContent = 'Stop recording';
    note('recState', 'Recording your turn. Turn by gyro, drag or keys, then press C or Stop recording.', 'rec');
  },
  sample(now) {
    const c = this.cur; if (!c) return;
    const ms = Math.round(now - c.t0);
    if (ms - c.last < this.GAP_MS) return;
    c.last = ms; c.samples.push([ms, Math.round((Motion.uyaw - c.u0) * 100)]);
    if (ms >= this.MAX_MS) this.stop();
  },
  stop() {
    const c = this.cur; if (!c) return;
    this.cur = null; $('recBtn').textContent = 'Start recording';
    const ms = Math.round(performance.now() - c.t0);
    if (ms > c.last) c.samples.push([ms, Math.round((Motion.uyaw - c.u0) * 100)]);
    if (ms < 500) { note('recState', 'Too short to keep: record for at least half a second.', 'rec'); return; }
    const a = this.load();
    const r = { id: 'r' + Date.now().toString(36), name: `Turn ${a.length + 1}`, created: new Date().toISOString(),
      start: Math.round(wrap360(c.u0) * 100) / 100, dur: ms, samples: c.samples };
    a.push(r);
    if (!this.store(a)) { note('recState', 'Could not save the recording: browser storage is full or blocked.', 'rec'); return; }
    this.render(r.id);
    note('recState', `Saved "${r.name}": ${this.summary(r)}.`, 'rec');
  },
  // Duration, the total turning and the span of headings, in words.
  summary(r) {
    const S = r.samples; let path = 0, lo = 0, hi = 0;
    for (let i = 1; i < S.length; i++) { path += Math.abs(S[i][1] - S[i - 1][1]) / 100; lo = Math.min(lo, S[i][1] / 100); hi = Math.max(hi, S[i][1] / 100); }
    return `${secondsWords(r.dur / 1000)}, ${Math.round(path)} degrees of turning in all, over a span of ${Math.round(hi - lo)} degrees`;
  },
  /* Heading change in degrees, t seconds in. Past the end it holds the last value, or with
     loop it carries on from where the recording ended, so the motion never jumps. */
  at(r, t, loop) {
    const S = r.samples, end = S[S.length - 1], dur = end[0] / 1000;
    let base = 0;
    if (loop && dur > 0 && t > dur) { const k = Math.floor(t / dur); base = k * end[1] / 100; t -= k * dur; }
    const ms = Math.max(0, Math.min(t * 1000, end[0]));
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid][0] <= ms) lo = mid; else hi = mid; }
    const a = S[lo], b = S[hi], k = b[0] > a[0] ? (ms - a[0]) / (b[0] - a[0]) : 0;
    return base + (a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, k))) / 100;
  },
  // Fill both recording menus (this panel's and the block's), keeping the choices.
  render(chooseId) {
    const a = this.load(), keep = chooseId || $('recSel').value, keepSt = chooseId || $('stRec').value;
    for (const [id, sel] of [['recSel', keep], ['stRec', keepSt]]) {
      const el = $(id); el.textContent = '';
      // The block's menu also lists earlier active blocks, for a yoked replay.
      const ys = id === 'stRec' ? Yokes.load() : [];
      if (!a.length && !ys.length) { const o = document.createElement('option'); o.value = ''; o.textContent = 'No recordings yet'; el.append(o); continue; }
      const add = (parent, v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; parent.append(o); };
      const g1 = ys.length ? Object.assign(document.createElement('optgroup'), { label: 'Your recorded turns' }) : el;
      for (const r of a) add(g1, r.id, `${r.name} (${(r.dur / 1000).toFixed(1)} s)`);
      if (ys.length) {
        if (a.length) el.append(g1);
        const g2 = Object.assign(document.createElement('optgroup'), { label: 'Earlier active blocks, trial by trial (yoked)' });
        for (const y of ys.slice().reverse()) add(g2, 'y:' + y.id, cap1(Yokes.label(y)));
        el.append(g2);
      }
      const vals = [...el.querySelectorAll('option')].map(o => o.value);
      el.value = vals.includes(sel) ? sel : a.length ? a[a.length - 1].id : vals[0];
    }
    const r = this.selected(); $('recName').value = r ? r.name : '';
    for (const id of ['recPlay', 'recRename', 'recExport', 'recDelete', 'recExportAll']) $(id).disabled = !a.length;
  },
  rename() {
    const r = this.selected(), name = $('recName').value.trim().slice(0, 60);
    if (!r) return;
    if (!name) { note('recState', 'Type a name first.', 'rec'); $('recName').focus(); return; }
    const a = this.load(); a.find(x => x.id === r.id).name = name; this.store(a); this.render(r.id);
    note('recState', `Renamed to "${name}".`, 'rec');
  },
  remove() {
    const r = this.selected(); if (!r) return;
    if (!confirm(`Delete the recording "${r.name}"? This cannot be undone.`)) return;
    if (Drive.rec && Drive.rec.id === r.id && !Study.running) Drive.stop();
    this.store(this.load().filter(x => x.id !== r.id)); this.render();
    note('recState', `Deleted "${r.name}".`, 'rec');
    // With the last recording gone the Delete button is disabled; keep focus on something usable.
    if ($('recDelete').disabled && document.activeElement === $('recDelete')) $('recBtn').focus();
  },
  fileName(name) { return `${FILE_PREFIX}-turn-` + (name || 'recordings').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.json'; },
  exportOne() {
    const r = this.selected(); if (!r) return;
    saveFile(this.fileName(r.name), JSON.stringify({ format: `${FILE_PREFIX}-turns`, version: 1, recordings: [r] }, null, 1), 'application/json');
    Announce.say(`Downloading "${r.name}" as a JSON file.`, 'rec', true);
  },
  exportAll() {
    const a = this.load(); if (!a.length) return;
    saveFile(this.fileName('all'), JSON.stringify({ format: `${FILE_PREFIX}-turns`, version: 1, recordings: a }, null, 1), 'application/json');
    Announce.say(`Downloading ${a.length} recording${a.length === 1 ? '' : 's'} as a JSON file.`, 'rec', true);
  },
  // A readable recording, re-based so the first sample is [0, 0]; null when it cannot be read.
  normalise(r0) {
    if (!this.valid(r0)) return null;
    const t0 = r0.samples[0][0], y0 = r0.samples[0][1];
    const r = { id: /^[A-Za-z0-9_-]{1,40}$/.test(r0.id) ? r0.id : 'r' + Date.now().toString(36),
      name: String(r0.name || 'Imported turn').slice(0, 60), created: String(r0.created || new Date().toISOString()),
      start: Number.isFinite(+r0.start) ? wrap360(+r0.start) : 0, samples: r0.samples.map(s => [Math.round(s[0] - t0), Math.round(s[1] - y0)]) };
    r.dur = r.samples[r.samples.length - 1][0];
    return r.dur > 0 ? r : null;
  },
  // Accepts this page's own export, a bare list, or a single recording.
  importText(text) {
    let data; try { data = JSON.parse(text); } catch (e) { return { added: 0, bad: 1 }; }
    const list = Array.isArray(data) ? data : data && Array.isArray(data.recordings) ? data.recordings : [data];
    const a = this.load(); let added = 0, bad = 0;
    for (const r0 of list) {
      const r = this.normalise(r0);
      if (!r) { bad++; continue; }
      // Give a fresh id if this one is taken (random, so two imports in one millisecond cannot clash).
      while (a.some(x => x.id === r.id)) r.id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      a.push(r); added++;
    }
    if (added) this.store(a);
    this.render();
    return { added, bad };
  },
  async importFile(input) {
    const text = await readFile(input); input.value = '';
    if (text == null) return;
    const r = this.importText(text);
    note('recState', r.added ? `Imported ${r.added} recording${r.added === 1 ? '' : 's'}${r.bad ? `; ${r.bad} could not be read` : ''}.` : 'No recordings could be read from that file.', 'rec');
  },
  // P: replay the chosen recording from its own starting heading, or stop the replay.
  play() {
    if (Study.running) { Announce.say('Replays are run by the study block while it runs.', 'rec', true); return; }
    if (Drive.kind === 'replay') { Drive.stop(); $('recPlay').textContent = 'Replay'; note('recState', 'Replay stopped. You turn the view again.', 'rec'); return; }
    const r = this.selected();
    if (!r) { note('recState', 'No recording to replay yet. Press C to record a turn.', 'rec'); return; }
    Drive.replay(r, unwrapTo(r.start), false, () => { $('recPlay').textContent = 'Replay'; note('recState', `Replay of "${r.name}" finished. You turn the view again.`, 'rec'); });
    $('recPlay').textContent = 'Stop replay';
    note('recState', `Replaying "${r.name}", ${secondsWords(r.dur / 1000)}. Your own turning is ignored until it ends. Press P to stop.`, 'rec');
  },
  describeParts() {
    const p = [];
    if (this.cur) p.push(`Recording your turn, ${secondsWords((performance.now() - this.cur.t0) / 1000)} so far.`);
    if (Drive.kind === 'replay' && !Study.running) p.push(`Replaying the recording "${Drive.rec.name}".`);
    return p;
  }
};
