/* Blind A/B trials, where the mode (and optionally split) is hidden until you guess, and
   the blind-trial history kept with the profile and exported as CSV. */

import { Engine, gentleOn } from './engine.js';
import { FILE_PREFIX, Profiles, profileSlug, Settings } from './profiles.js';
import { selfMotion } from './motion.js';
import { MODE_NAMES, Scanner } from './scanner.js';
import { cropLog, Source } from './source.js';
import { $, csvCell } from './util.js';
import { Study } from './study/tasks.js';
import { lockModeRadios } from './ui/actions.js';
import { Announce, note } from './ui/announce.js';

// The blind trial under way: what it may draw, the guess, and the score of this page session.
export const Blind = {
  // withAnchor: this trial may be world-anchored, set from "Include world-anchored" at its start.
  // withManual: this trial may be manual, from "may also play manual" at its start.
  // withSplit: this trial also draws split-ear streams on or off, from "also switch split" at its start.
  // withChord: this trial may be all at once, from "may also play all at once" at its start.
  n: 0, ok: 0, withAnchor: false, withManual: false, withSplit: false, withChord: false, fallback: false,
  pool() {
    const pool = ['frame', 'live'];
    if (Settings.on('blindAnchor')) pool.push('anchor');
    if (Settings.on('blindManual')) pool.push('manual');
    if (Settings.on('blindChord')) pool.push('chord');
    return pool;
  },
  show(on) {
    $('blindBadge').classList.toggle('d-none', !on);
    $('guessFrame').classList.toggle('d-none', !on);
    $('guessLive').classList.toggle('d-none', !on);
    $('guessAnchor').classList.toggle('d-none', !(on && this.withAnchor));
    $('guessManual').classList.toggle('d-none', !(on && this.withManual));
    $('guessChord').classList.toggle('d-none', !(on && this.withChord));
    // K switches the all-at-once mode, except in a blind trial that may play it, where it is
    // the guess: the key moves to whichever control it works.
    const kGuess = on && this.withChord;
    if (kGuess) { $('guessChord').setAttribute('aria-keyshortcuts', 'K'); $('modeChord').removeAttribute('aria-keyshortcuts'); }
    else { $('modeChord').setAttribute('aria-keyshortcuts', 'K'); $('guessChord').removeAttribute('aria-keyshortcuts'); }
    lockModeRadios();
  },
  start() {
    if (Study.running) { Announce.say('Blind trials are paused while a study block runs.', 'blind', true); return; }
    this.withAnchor = Settings.on('blindAnchor'); this.withManual = Settings.on('blindManual'); this.withChord = Settings.on('blindChord'); this.withSplit = Settings.on('blindSplit'); this.fallback = false;
    const pool = this.pool();
    Scanner.blind = true; Scanner.blindMode = pool[Math.floor(Math.random() * pool.length)];
    Scanner.blindSplit = this.withSplit ? Math.random() < 0.5 : null;
    this.show(true);
    const keys = 'F for frame, L for live' + (this.withAnchor ? ', A for world-anchored' : '') + (this.withManual ? ', G for manual' : '') + (this.withChord ? ', K for all at once' : '') +
      (this.withSplit ? '. Split-ear streams may be on or off' : '');
    note('blindMsg', Engine.running
      ? `Blind trial started. Mode hidden. Turn for a few sweeps (auto-turn helps), then guess: ${keys}.`
      : `Blind trial started. Mode hidden. Press Start sound, turn for a few sweeps, then guess: ${keys}.`, 'blind');
  },
  guess(m) {
    if (!Scanner.blind) { Announce.say('No blind trial is running. Press B to start one.', 'blind', true); return; }
    if ((m === 'anchor' && !this.withAnchor) || (m === 'manual' && !this.withManual) || (m === 'chord' && !this.withChord)) return;
    this.n++; const right = m === Scanner.blindMode; if (right) this.ok++;
    History.add(Scanner.blindMode, m);
    const splitSaid = this.withSplit ? `, with split-ear streams ${Scanner.blindSplit ? 'on' : 'off'}` : '';
    note('blindMsg', `${right ? 'Correct' : 'Not this time'}: it was ${MODE_NAMES[Scanner.blindMode]}${splitSaid}. Score ${this.ok} of ${this.n} this session.`, 'blind');
    // The guess buttons are about to disappear; keep keyboard focus somewhere sensible.
    const a = document.activeElement, lost = ['guessFrame', 'guessLive', 'guessAnchor', 'guessManual', 'guessChord'].some(id => a === $(id));
    Scanner.blind = false; Scanner.blindSplit = null; this.show(false);
    if (lost) $('blindBtn').focus();
  }
};

/* ============ Blind-trial history, kept in this browser ============ */
/* A session is one page load. Every guess is stored with the settings it was made
   under, so results can be exported and compared later. */
export const History = {
  MAX: 2000, session: new Date().toISOString(),
  COLS: ['session', 'time', 'truth', 'guess', 'correct', 'scanT', 'res', 'width', 'narrowWhenTurning', 'autoMode', 'autoSpeed', 'source', 'restart', 'side', 'withAnchor', 'withManual', 'split', 'withSplit', 'fallback', 'gentle', 'withChord', 'motionLayer', 'fovea', 'edges', 'splitPattern', 'motionEstimate', 'crop'],
  load() { return Profiles.getBig('trials'); },
  store(a) { Profiles.setBig('trials', a.slice(-this.MAX)); },
  // An imported row: a known played mode and guess and a readable time; other fields only if plain values.
  clean(r) {
    if (!r || typeof r !== 'object' || !MODE_NAMES[r.truth] || !MODE_NAMES[r.guess] || isNaN(Date.parse(r.time))) return null;
    const out = {};
    for (const k of History.COLS) if (r[k] != null && typeof r[k] !== 'object') out[k] = r[k];
    if (typeof r.session !== 'string' || !r.session) return null;
    out.correct = r.truth === r.guess;
    return out;
  },
  key: r => [r.session, r.time, r.truth, r.guess].join('|'),
  add(truth, guess) {
    const p = Scanner.p || {}, a = this.load();
    a.push({ session: this.session, time: new Date().toISOString(), truth, guess, correct: truth === guess,
      scanT: p.T, res: `${p.cols}x${p.rows}`, width: Settings.num('width'), narrowWhenTurning: $('fieldMode').value === 'narrow',
      autoMode: $('autoMode').value, autoSpeed: Settings.num('autoSpeed'), source: Source.kind,
      restart: Settings.on('restartTurn'), side: $('startSide').value, withAnchor: Blind.withAnchor, withManual: Blind.withManual,
      split: !!(Scanner.p && Scanner.p.split), withSplit: Blind.withSplit, fallback: Blind.fallback, gentle: gentleOn(),
      withChord: Blind.withChord, motionLayer: !!p.ml, fovea: Scanner.foveaName(), edges: Scanner.edgesOn(), splitPattern: p.split ? p.spat : '',
      motionEstimate: selfMotion(), crop: cropLog() });
    this.store(a); this.render();
  },
  csv() {
    const cols = this.COLS;
    const head = ['session_start', 'time', 'played', 'guess', 'correct', 'scan_time_s', 'resolution', 'field_width_pct', 'narrow_when_turning', 'auto_turn', 'auto_speed_deg_per_s', 'source', 'restart_on_turn', 'start_side', 'anchored_in_pool', 'manual_in_pool', 'played_split', 'split_in_pool', 'single_stream_fallback', 'gentle', 'all_at_once_in_pool', 'motion_layer', 'fovea', 'edges', 'split_pattern', 'motion_estimate', 'crop_pct'];
    return [head.join(',')].concat(this.load().map(r => cols.map(c => csvCell(r[c])).join(','))).join('\r\n') + '\r\n';
  },
  render() {
    const a = this.load(), mine = a.filter(r => r.session === this.session);
    const okAll = a.filter(r => r.correct).length, okMine = mine.filter(r => r.correct).length;
    const sessions = new Set(a.map(r => r.session)).size;
    $('histCount').textContent = a.length ? `(${a.length})` : '';
    $('histSummary').textContent = a.length
      ? `This session: ${okMine} of ${mine.length} correct. All sessions of this profile: ${okAll} of ${a.length} correct over ${sessions} session${sessions === 1 ? '' : 's'}.`
      : 'No trials yet.';
    const time = iso => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    $('histTable').hidden = !a.length;
    const tb = $('histRows'); tb.textContent = '';
    for (const r of a.slice(-20).reverse()) {
      const tr = document.createElement('tr');
      for (const t of [time(r.time), r.session === this.session ? 'This one' : time(r.session), MODE_NAMES[r.truth] + (r.withSplit ? (r.split ? ', split' : ', not split') : ''), MODE_NAMES[r.guess], r.correct ? 'Correct' : 'Wrong']) {
        const td = document.createElement('td'); td.textContent = t; tr.append(td);
      }
      tb.append(tr);
    }
  },
  async copy() {
    const text = this.csv(), n = this.load().length;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      // Older browsers and some file:// pages: fall back to a hidden text area.
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'visually-hidden';
      document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) {}
      ta.remove();
    }
    Announce.say(ok ? `Copied ${n} trial${n === 1 ? '' : 's'} as CSV.` : 'Copying was blocked by the browser. Use Download CSV instead.', 'history', true);
  },
  download() {
    const url = URL.createObjectURL(new Blob([this.csv()], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `${FILE_PREFIX}-trials-${profileSlug()}.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    Announce.say('Downloading the trial history as a CSV file.', 'history', true);
  },
  clear() {
    if (!confirm(`Delete the whole blind-trial history of the profile "${Profiles.active().name}"?`)) return;
    this.store([]); Blind.n = Blind.ok = 0; this.render();
    Announce.say('Trial history cleared.', 'history', true);
  }
};
