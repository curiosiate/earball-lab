/* The scan parameters sent to the synth: the mode (with blind trials and study blocks that
   set it), the field and its narrowing while turning, split-ear streams, the foveated
   centre, edge emphasis, the motion layer, and restarting the sweep on a turn. Also the
   mode names, and whether the mode or split is hidden from the figures. */

import { Blind } from './blind.js';
import { Engine, gentleOn } from './engine.js';
import { Motion, selfMotion, TurnState } from './motion.js';
import { Settings } from './profiles.js';
import { Source } from './source.js';
import { $, FOV } from './util.js';
import { Study } from './study/tasks.js';

/* ============ Narrowing the field while turning ============ */
/* k runs from 0 (full width) to 1 (narrowest). It follows the turn speed only while the
   turning state (with its dead zone and hysteresis) says you are turning, and holds for
   HOLD ms after you stop, so gyro noise or drift while you are still never moves the
   field. It used to follow the raw turn speed, so small readings resized it all the time. */
export const Narrow = {
  k: 0, until: 0, HOLD: 500,
  update(now) {
    if (TurnState.state !== 'still') { this.k = Math.min(1, Math.abs(Motion.omega) / Settings.num('fullSpeed')); this.until = now + this.HOLD; }
    else if (now > this.until) this.k = 0;
  }
};
/* The field choice "restart on a turn" is the restart option itself: choosing it ticks
   "Restart the sweep when a turn starts or reverses", and unticking that box (or R)
   moves the choice back to a fixed field. */
export function syncFieldMode(from) {
  const fm = $('fieldMode'), rt = $('restartTurn');
  if (from === 'fieldMode') { if ((fm.value === 'restart') !== rt.checked) { rt.checked = fm.value === 'restart'; Settings.save(rt); } }
  else if (!rt.checked && fm.value === 'restart') { fm.value = 'fixed'; Settings.save(fm); }
  else if (rt.checked && fm.value !== 'restart') { fm.value = 'restart'; Settings.save(fm); }
  Restart.syncDir();
}

/* ============ Restart the sweep on a turn ============ */
/* When turning starts or reverses, start a new sweep at once instead of waiting for the
   current one to end. Start side "left" always begins at the left edge; "toward" begins
   at the edge you are turning toward, so a right turn sweeps right to left. Restarts
   are at least restartGap ms apart; one inside the gap only sets the next sweep's side. */
export const Restart = {
  lastAt: -1e9, count: 0,
  dirFor(st) { return $('startSide').value === 'toward' && st === 'right' ? -1 : 1; },
  onTurn(st, now) {
    if (!Settings.on('restartTurn')) return;
    const dir = this.dirFor(st);
    if (Engine.running && now - this.lastAt >= Settings.num('restartGap')) { this.lastAt = now; this.count++; Engine.restart(dir); }
    else Engine.setDir(dir);
  },
  // Back to left-to-right sweeps whenever the option or the start side no longer allows another side.
  syncDir() { if (!Settings.on('restartTurn') || $('startSide').value !== 'toward') Engine.setDir(1); }
};

// The foveation strengths a of the warp in ScanSynth.fovPos: the centre is 1 / (1 − a) times denser.
export const FOVEA = { uniform: 0, mild: 0.4, strong: 0.7 };
// The modes with no sweep: manual and all at once.
export const noSweep = m => m === 'manual' || m === 'chord';
// The scan in force, and push(), which sends the parameters to the synth when they change.
export const Scanner = {
  last: '', blind: false, blindMode: 'frame', p: null,
  // A running study block sets the mode itself (Study.mode), ahead of any blind trial.
  mode() { return Study.mode || (this.blind ? this.blindMode : (document.querySelector('input[name=mode]:checked') || { value: 'frame' }).value); },
  // Split-ear streams on or off: a study block, then a blind trial that draws it, then the box.
  blindSplit: null,
  split() {
    if (Study.running && Study.split != null) return Study.split;
    if (this.blind && this.blindSplit != null) return this.blindSplit;
    return Settings.on('split');
  },
  // The motion layer, the foveated centre and edge emphasis: a study block's factor when it
  // sets one (Study.f), else the controls.
  mlOn() { return Study.running && Study.f.mlayer != null ? Study.f.mlayer : Settings.on('mlayer'); },
  foveaName() {
    if (Study.running && Study.f.fovea != null) return Study.f.fovea ? ($('fovea').value === 'uniform' ? 'mild' : $('fovea').value) : 'uniform';
    return $('fovea').value;
  },
  edgesOn() { return Study.running && Study.f.edges != null ? Study.f.edges : Settings.on('edges'); },
  window(cols) {
    let w = Settings.num('width') / 100;
    if ($('fieldMode').value === 'narrow') {
      const mn = Math.min(Settings.num('minWidth') / 100, w);
      w = w + (mn - w) * Narrow.k;
    }
    const K = Math.max(1, Math.min(cols, Math.round(w * cols))), w0 = Math.floor((cols - K) / 2);
    return { w0, w1: w0 + K - 1 };
  },
  push() {
    const [cols, rows] = $('res').value.split('x').map(Number);
    let fl = Settings.num('fl'), fh = Settings.num('fh');
    if (!(fl > 0)) fl = 500; if (!(fh > fl)) fh = fl * 2;
    const win = this.window(cols);
    // Gentle sound leaves out the click; with it off the parameters are exactly as before.
    const p = { cols, rows, T: Settings.num('scanT'), fl, fh, mode: this.mode(), w0: win.w0, w1: win.w1, tick: Settings.on('tick') && !gentleOn(),
      fov: viewDegrees(), pano: Source.kind === 'scene', mpos: Settings.num('slicePos') / 100, aend: $('anchorEnd').value };
    // [WHY] The split keys are sent only while split is on, so with it off the parameters
    // are exactly the ones sent before split existed.
    if (this.split()) Object.assign(p, { split: true, spat: $('splitPat').value, scross: Settings.on('splitCross'), sov: Settings.num('splitOv'),
      stime: $('splitTime').value, sstereo: $('splitStereo').value, stell: $('splitTell').value, ssemi: Settings.num('splitSemi'),
      mposL: Settings.num('sliceL') / 100, mposR: Settings.num('sliceR') / 100 });
    // [WHY] Likewise each further option adds its keys only while it is on, so with all of them
    // off the parameters, and so the sound, are exactly what they were before.
    const fov = FOVEA[this.foveaName()];
    if (fov) p.fovea = fov;
    if (p.mode === 'chord' && $('chordBands').value !== 'all') p.cband = +$('chordBands').value;
    if (this.mlOn()) p.ml = { style: $('mlStyle').value, lvl: Settings.num('mlLevel') / 100 * 1.5, only: Settings.on('mlOnly') };
    const s = JSON.stringify(p);
    if (s !== this.last) { this.last = s; Engine.setParams(p); }
    this.p = p;
    return p;
  }
};
/* The width of the view in degrees: 66, or with the picture estimate as self-motion, the
   "screen width in degrees" setting, so the world-anchored mode holds a direction steady
   against the picture's measured shift. */
export function viewDegrees() { return selfMotion() === 'picture' ? Settings.num('screenDeg') || FOV : FOV; }
// The scan modes in words.
export const MODE_NAMES = { frame: 'frame snapshot', live: 'live column', anchor: 'world-anchored', manual: 'manual centre slice', chord: 'all at once' };
/* The scan mode is hidden from the figures during a blind trial and a blind study block. */
export function modeHidden() { return Scanner.blind || Study.blind; }
/* Split is part of the hidden draw of a blind trial, or of a random study block. */
export function splitHidden() { return (Scanner.blind && Blind.withSplit) || (Study.running && !!Study.cfg && Study.cfg.split === 'random'); }
