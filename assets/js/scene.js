/* The virtual 360-degree room: its objects, the wide picture they are drawn into, the view
   at a heading, the whole-room panorama for the world-anchored mode and the motion layer,
   and the ball that circles the room. */

import { Settings } from './profiles.js';
import { FOV, VH, VW, wrap360 } from './util.js';
import { Study } from './study/tasks.js';

// The room: its objects by azimuth (0 is the pole), its wide picture W pixels across, and the ball.
export const Scene = {
  W: Math.round(VW * 360 / FOV),
  objs: [{ az: 0, name: 'pole' }, { az: 40, name: 'door' }, { az: 90, name: 'ramp' }, { az: 150, name: 'lamp' },
         { az: 210, name: 'stairs' }, { az: 270, name: 'table' }, { az: 320, name: 'twin poles' }],
  canvas: null,
  build() {
    const c = document.createElement('canvas'); c.width = this.W; c.height = VH;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, this.W, VH);
    g.fillStyle = '#3a3a3a'; g.fillRect(0, 222, this.W, 2);
    for (const shift of [-this.W, 0, this.W]) for (const o of this.objs) this.draw(g, o.name, o.az / 360 * this.W + shift);
    this.canvas = c;
  },
  draw(g, name, x) {
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round';
    switch (name) {
      case 'pole': g.fillRect(x - 4, 20, 8, 202); break;
      case 'door': g.lineWidth = 8; g.strokeStyle = '#ddd'; g.strokeRect(x - 30, 50, 60, 172); break;
      case 'ramp': g.lineWidth = 6; g.beginPath(); g.moveTo(x - 55, 215); g.lineTo(x + 55, 55); g.stroke(); break;
      case 'lamp': g.beginPath(); g.arc(x, 70, 22, 0, Math.PI * 2); g.fill(); break;
      case 'stairs': for (let i = 0; i < 5; i++) g.fillRect(x - 55 + i * 22, 222 - (i + 1) * 30, 22, (i + 1) * 30); break;
      case 'table': g.fillRect(x - 45, 130, 90, 10); g.fillRect(x - 40, 140, 5, 82); g.fillRect(x + 35, 140, 5, 82); break;
      case 'twin poles': g.fillRect(x - 8, 40, 4, 182); g.fillRect(x + 4, 40, 4, 182); break;
    }
  },
  xOf(az, yaw) { return ((az - yaw + 540) % 360 - 180) / FOV * VW + VW / 2; },
  render(g, yaw, t, moving) {
    const W = this.W, sx = (((yaw - FOV / 2) / 360 * W) % W + W) % W, w1 = Math.min(VW, W - sx);
    g.drawImage(this.canvas, sx, 0, w1, VH, 0, 0, w1, VH);
    if (w1 < VW) g.drawImage(this.canvas, 0, 0, VW - w1, VH, w1, 0, VW - w1, VH);
    const az = moving ? this.ballAz(t) : null;
    if (az != null) {
      const x = this.xOf(az, yaw);
      if (x > -20 && x < VW + 20) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x, 165, 11, 0, Math.PI * 2); g.fill(); }
    }
    if (Study.probe != null) { const x = this.xOf(Study.probe, yaw); if (x > -20 && x < VW + 20) this.drawProbe(g, x); }
  },
  // The change-detection object: a bright upright block, unlike anything else in the room.
  drawProbe(g, x) { g.fillStyle = '#fff'; g.fillRect(x - 12, 95, 24, 50); },
  /* The whole 360° room as one wide picture, with the moving ball, for the
     world-anchored mode: it can sound a direction that is no longer in view. */
  pano: null,
  renderPano(t, moving) {
    if (!this.pano) { this.pano = document.createElement('canvas'); this.pano.width = this.W; this.pano.height = VH; }
    const g = this.pano.getContext('2d');
    g.drawImage(this.canvas, 0, 0);
    const az = moving ? this.ballAz(t) : null;
    if (az != null) {
      const x = az / 360 * this.W;
      g.fillStyle = '#fff';
      for (const sh of [-this.W, 0, this.W]) { g.beginPath(); g.arc(x + sh, 165, 11, 0, Math.PI * 2); g.fill(); }
    }
    if (Study.probe != null) for (const sh of [-this.W, 0, this.W]) this.drawProbe(g, Study.probe / 360 * this.W + sh);
    return this.pano;
  },
  /* The free ball's azimuth, 0 to 360, advanced every frame by the speed setting times the
     frame's own time step (stepBall) and wrapped, so it circles the room for as long as the
     page is open, and a change of speed carries on from where the ball is instead of
     jumping. A study trial can still move the ball on a path of its own (or hide it); the
     free ball keeps its place meanwhile. */
  ballPhase: 0,
  stepBall(dt) {
    const sp = Settings.num('ballSpeed');
    if (Number.isFinite(dt) && dt > 0 && Number.isFinite(sp)) this.ballPhase = wrap360(this.ballPhase + sp * dt);
  },
  ballAz(t) { return Study.ball ? Study.ball(t) : this.ballPhase; },
  labels(g, yaw) {
    g.font = '11px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.8)';
    for (const o of this.objs) { const x = this.xOf(o.az, yaw); if (x > -30 && x < VW + 30) g.fillText(o.name, x, 236); }
  }
};

/* The ball is drawn when the setting says so, unless a study trial decides (Study.ballOn). */
export function ballShown() { return Study.ballOn != null ? Study.ballOn : Settings.on('moving'); }
