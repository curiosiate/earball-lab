/* The main loop: each frame turns the view, draws the source, estimates the picture's own
   shift when that is the self-motion source, captures its grid (with the panorama, the
   motion layer and edge emphasis when they are on), sends it to the audio engine, and
   draws the overlays, the heard picture and the figures. */

import { Engine } from './engine.js';
import { anchorOverlay, Heard, overlay } from './heard.js';
import { Edges, Imager, MotionLayer, PanoImager, PictureShift } from './imager.js';
import { anchorYaw, Drive, Motion, selfMotion, TurnState } from './motion.js';
import { Settings } from './profiles.js';
import { Recs } from './recordings.js';
import { Narrow, noSweep, Scanner } from './scanner.js';
import { ballShown, Scene } from './scene.js';
import { cropRect, Source } from './source.js';
import { renderStats, Stats } from './stats.js';
import { $, FOV, VH } from './util.js';
import { Study } from './study/tasks.js';
import { updateViewValue, view } from './ui/view.js';

/* Main-thread time per frame, for the figures and the checks: a running mean and the slowest. */
export const FrameTime = { mean: 0, max: 0, n: 0, add(ms) { this.n++; this.mean += (ms - this.mean) / Math.min(this.n, 120); this.max = Math.max(this.max * 0.995, ms); } };

const vg = view.getContext('2d'), hg = $('heard').getContext('2d');
let lastT = performance.now(), lastStats = 0, lastVf = -1;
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
  // The gyro moves the heading in the room, and elsewhere only when it is the chosen self-motion source.
  const self = selfMotion();
  Motion.useGyro = self === 'room' || self === 'gyro';
  Motion.update(dt);
  Drive.step(now, dt);
  Recs.sample(now);
  Study.tick(now);
  if (noSweep(Scanner.mode())) Stats.sampleYaw(now);
  TurnState.update(now);
  Narrow.update(now);
  const ok = Source.render(vg, Motion.yaw, now / 1000);
  // The picture's own shift, read from the view just drawn (before any overlay), once per new frame.
  let est = null;
  if (self === 'picture') {
    if (ok) {
      // [HAZARD] Without frame callbacks (an older browser, or none arriving for 250 ms) every
      // frame is compared: a repeated frame then measures about 0, which is still right.
      const fresh = !Source.rvfc || Source.vfCount !== lastVf || now - Source.vfAt > 250; lastVf = Source.vfCount;
      est = PictureShift.update(view, fresh, { mask: Settings.num('hudMask') / 100, vertical: Settings.on('estVertical') });
      // The picture sliding left (fx below 0) is a turn to the right.
      Motion.pictureStep(est.fresh ? -est.fx * Settings.num('screenDeg') : null, dt, true);
    } else Motion.pictureStep(null, dt, true);
  } else { Motion.pictureStep(null, dt, false); if (PictureShift.prev) PictureShift.reset(); }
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
      // With the picture estimate the shift to undo is the one measured; with none, nothing.
      const pic = self === 'picture' ? { cols: est ? -est.fx * p.cols : 0, rows: est ? -est.fy * p.rows : 0 } : self === 'none' ? { cols: 0, rows: 0 } : null;
      const r = room ? MotionLayer.update(pano, pw, 'pano', p.cols, p.rows, Motion.uyaw, dt) : MotionLayer.update(grid, p.cols, 'view', p.cols, p.rows, Motion.uyaw, dt, pic);
      Engine.setResid(r ? new Float32Array(r) : new Float32Array(p.cols * p.rows), p.cols, p.rows);
      MotionLayer.announce(now);
    } else if (MotionLayer.prev) MotionLayer.reset();
    if (edges) grid = Edges.apply(grid, p.cols, p.rows, amt, false);
    Engine.setFrame(grid, p.cols, p.rows, Source.stamp(), anchorYaw());
    if (p.mode === 'anchor' && room) Engine.setPano(edges ? Edges.apply(pano, pw, p.rows, amt, true) : pano, pw, p.rows, Source.stamp());
  }
  if (Source.kind === 'scene') Scene.labels(vg, Motion.yaw);
  else if (ok) cropTag(vg);
  if (Engine.running) { overlay(vg, Heard.split ? -1 : Heard.vcur, Heard.cols, Heard.w0, Heard.w1, Heard.split ? { curs: Heard.vcurs, ranges: Heard.ranges } : null); anchorOverlay(vg); }
  else overlay(vg, -1, p.cols, p.w0, p.w1);
  Heard.draw(hg);
  if (now - lastStats > 200) { lastStats = now; renderStats(p); updateViewValue(now); Study.updateTurnText(now); }
}
// The crop in use, as a text tag on the view (drawn after the grid is read, so it is never heard).
function cropTag(g) {
  const c = cropRect();
  if (!c.on) return;
  const t = `crop ${Math.round(c.x)}–${Math.round(c.x + c.w)}% across, ${Math.round(c.y)}–${Math.round(c.y + c.h)}% down`;
  g.save(); g.font = '11px system-ui, sans-serif'; g.textAlign = 'left';
  const w = g.measureText(t).width + 8;
  g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(2, VH - 18, w, 16);
  g.fillStyle = '#fff'; g.fillText(t, 6, VH - 6); g.restore();
}
// Starts the loop at the next frame.
export function startLoop() { requestAnimationFrame(loop); }
