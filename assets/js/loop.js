/* The main loop: each frame turns the view, draws the source, captures its grid (with the
   panorama, the motion layer and edge emphasis when they are on), sends it to the audio
   engine, and draws the overlays, the heard picture and the figures. */

import { Engine } from './engine.js';
import { anchorOverlay, Heard, overlay } from './heard.js';
import { Edges, Imager, MotionLayer, PanoImager } from './imager.js';
import { anchorYaw, Drive, Motion, TurnState } from './motion.js';
import { Settings } from './profiles.js';
import { Recs } from './recordings.js';
import { Narrow, noSweep, Scanner } from './scanner.js';
import { ballShown, Scene } from './scene.js';
import { Source } from './source.js';
import { renderStats, Stats } from './stats.js';
import { $, FOV } from './util.js';
import { Study } from './study/tasks.js';
import { updateViewValue, view } from './ui/view.js';

/* Main-thread time per frame, for the figures and the checks: a running mean and the slowest. */
export const FrameTime = { mean: 0, max: 0, n: 0, add(ms) { this.n++; this.mean += (ms - this.mean) / Math.min(this.n, 120); this.max = Math.max(this.max * 0.995, ms); } };

const vg = view.getContext('2d'), hg = $('heard').getContext('2d');
let lastT = performance.now(), lastStats = 0;
let loopErrors = 0;
function loop(now) {
  // [HAZARD] The next frame is asked for first, so one thrown error can no longer stop the
  // room, the ball and the sound for good; errors are still reported, a few at most.
  requestAnimationFrame(loop);
  const t0 = performance.now();
  try { frame(now); } catch (e) { if (loopErrors++ < 3) console.error(e); }
  FrameTime.add(performance.now() - t0);
}
function frame(now) {
  // Some embedded viewers call the frame callback without a usable time; fall back to the page clock.
  if (!Number.isFinite(now)) now = performance.now();
  const raw = Math.max(0, (now - lastT) / 1000), dt = Math.min(0.1, raw); lastT = now;
  // The ball keeps real time through slow frames (up to a second), so its speed holds on a busy phone.
  Scene.stepBall(Math.min(1, raw));
  Motion.update(dt);
  Drive.step(now, dt);
  Recs.sample(now);
  Study.tick(now);
  if (noSweep(Scanner.mode())) Stats.sampleYaw(now);
  TurnState.update(now);
  Narrow.update(now);
  const ok = Source.render(vg, Motion.yaw, now / 1000);
  const p = Scanner.push();
  if (ok && Engine.running) {
    // The heading goes with every picture: the world-anchored mode measures turning against it
    // (the other modes do not use it). With "place ahead by the audio delay" it is the
    // heading expected when this sound reaches the ears: now plus turn speed × output delay.
    // [WHY] With the motion layer and edge emphasis off this is the same work as before:
    // one view grid, and the panorama only for the world-anchored mode in the room.
    const room = Source.kind === 'scene', pw = Math.round(p.cols * 360 / FOV), edges = Scanner.edgesOn(), amt = Settings.num('edgeAmt') / 100;
    let grid = Imager.capture(view, p.cols, p.rows), pano = null;
    if (room && (p.mode === 'anchor' || p.ml)) pano = PanoImager.capture(Scene.renderPano(now / 1000, ballShown()), pw, p.rows);
    if (p.ml) {
      // The motion layer reads the raw brightness (before edge emphasis): in the room the
      // panorama, for an exact comparison; otherwise the view, shifted by the turn.
      const r = room ? MotionLayer.update(pano, pw, 'pano', p.cols, p.rows, Motion.uyaw, dt) : MotionLayer.update(grid, p.cols, 'view', p.cols, p.rows, Motion.uyaw, dt);
      Engine.setResid(r ? new Float32Array(r) : new Float32Array(p.cols * p.rows), p.cols, p.rows);
      MotionLayer.announce(now);
    } else if (MotionLayer.prev) MotionLayer.reset();
    if (edges) grid = Edges.apply(grid, p.cols, p.rows, amt, false);
    Engine.setFrame(grid, p.cols, p.rows, Source.stamp(), anchorYaw());
    if (p.mode === 'anchor' && room) Engine.setPano(edges ? Edges.apply(pano, pw, p.rows, amt, true) : pano, pw, p.rows, Source.stamp());
  }
  if (Source.kind === 'scene') Scene.labels(vg, Motion.yaw);
  if (Engine.running) { overlay(vg, Heard.split ? -1 : Heard.vcur, Heard.cols, Heard.w0, Heard.w1, Heard.split ? { curs: Heard.vcurs, ranges: Heard.ranges } : null); anchorOverlay(vg); }
  else overlay(vg, -1, p.cols, p.w0, p.w1);
  Heard.draw(hg);
  if (now - lastStats > 200) { lastStats = now; renderStats(p); updateViewValue(now); Study.updateTurnText(now); }
}
// Starts the loop at the next frame.
export function startLoop() { requestAnimationFrame(loop); }
