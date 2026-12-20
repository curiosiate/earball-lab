/* From picture to grid: the brightness grid of the view and of the panorama (Imager,
   PanoImager), edge emphasis (Edges), the motion layer's residual, what moved beyond
   your own turning (MotionLayer), and the picture's own shift between frames, the
   self-motion estimate of the non-room sources (PictureShift). */

import { Engine } from './engine.js';
import { Settings } from './profiles.js';
import { estimateShift, MIN_CONF } from './shift.js';
import { FOV } from './util.js';
import { Study } from './study/tasks.js';
import { Announce } from './ui/announce.js';

/* ============ Frame → brightness grid ============ */
export const Imager = {
  c: document.createElement('canvas'), g: null,
  capture(src, cols, rows) {
    const c = this.c;
    if (!this.g || c.width !== cols || c.height !== rows) { c.width = cols; c.height = rows; this.g = c.getContext('2d', { willReadFrequently: true }); }
    const g = this.g;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, cols, rows);
    const d = g.getImageData(0, 0, cols, rows).data, out = new Float32Array(cols * rows);
    const gam = Settings.num('gamma'), fl = Math.min(0.95, Settings.num('floor')), inv = Settings.on('invertImg');
    for (let i = 0, j = 0; i < out.length; i++, j += 4) {
      let v = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
      if (inv) v = 1 - v;
      v = (v - fl) / (1 - fl);
      out[i] = v <= 0 ? 0 : Math.pow(Math.min(v, 1), gam);
    }
    return out;
  }
};
// A second grid of its own size, for the 360° panorama of the world-anchored mode.
export const PanoImager = { ...Imager, c: document.createElement('canvas'), g: null };

/* ============ Edge emphasis ============ */
/* A pre-pass on the brightness grid: the Sobel gradient magnitude (how sharply brightness
   changes at each cell, 1 for a full black-to-white step) mixed with the brightness by the
   amount, so outlines are louder and flat areas quieter. wrap: the grid is the 360°
   panorama, whose left and right edges meet. Returns a new grid; the input is untouched.
   The operator is Irwin Sobel and Gary Feldman's (1968); edge detection before sonifying
   is also part of the PSVA (Capelle, Trullemans, Arno and Veraart, 1998). */
export const Edges = {
  apply(src, w, h, amt, wrap) {
    const out = new Float32Array(w * h), cx = x => wrap ? (x + w) % w : Math.max(0, Math.min(w - 1, x));
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1) * w, y1 = y * w, y2 = Math.min(h - 1, y + 1) * w;
      for (let x = 0; x < w; x++) {
        const xl = cx(x - 1), xr = cx(x + 1);
        const gx = (src[y0 + xr] + 2 * src[y1 + xr] + src[y2 + xr]) - (src[y0 + xl] + 2 * src[y1 + xl] + src[y2 + xl]);
        const gy = (src[y2 + xl] + 2 * src[y2 + x] + src[y2 + xr]) - (src[y0 + xl] + 2 * src[y0 + x] + src[y0 + xr]);
        const mag = Math.min(1, Math.sqrt(gx * gx + gy * gy) / 4);
        out[y1 + x] = (1 - amt) * src[y1 + x] + amt * mag;
      }
    }
    return out;
  }
};

/* ============ Motion layer: what moved beyond your own turning ============ */
/* Frame differencing for motion, as in Ambard, Benezeth and Pfister (2015), Frontiers in
   ICT 2:20. Each frame the brightness grid is compared with the previous one moved by the heading
   change since then (columns shift by heading change ÷ field of view × columns: turning
   right slides the world left), and what differs is the residual, heard as its own layer.
   - Virtual room (exact): both pictures are taken from the whole 360° room (the panorama,
     the same one the world-anchored mode uses), each read at the current heading at the
     same fractional columns. The room's own walls and objects are identical in both, so
     turning leaves exactly nothing; only the ball and a change-detection object differ.
   - Camera and video (an estimate): the previous view grid is shifted by the turn, read
     between columns; columns that slid in from outside the view have no earlier picture,
     so they are left silent. Tilt, walking (parallax), lens distortion, the gyro's own
     error and camera noise are not compensated: the threshold keeps small differences out.
   - Picture estimate (camera, video or screen, when chosen): as above, but the shift is the
     one PictureShift measured from the pictures themselves, sideways and, when on, up or
     down, instead of the heading change.
   Above the threshold th a difference d counts as (d − th) / (1 − th). The result is held
   and fades with time constant HOLD s (moved along with your turning too), so one frame's
   change is long enough to hear and a video that repeats frames does not flicker. */
export const MotionLayer = {
  HOLD: 0.06, prev: null, prevYaw: 0, kind: '', hold: null, w: 0, h: 0, side: null, sideAt: 0, saidAt: -1e9, saidSide: null,
  reset() { this.prev = null; this.hold = null; },
  // cur: this frame's raw brightness grid (the view's cols × rows, or the panorama's pw × rows
  // in the room, kind 'pano'). pic (view only): { cols, rows }, the picture's own shift to
  // undo, in grid cells (positive: the picture slid left, or up), used in place of the heading
  // change. Returns the held residual as cols × rows, or null at the start.
  update(cur, cw, kind, cols, rows, yaw, dt, pic = null) {
    if (!this.prev || this.prev.length !== cur.length || this.kind !== kind || this.w !== cols || this.h !== rows) {
      this.prev = new Float32Array(cur); this.prevYaw = yaw; this.kind = kind; this.w = cols; this.h = rows;
      this.hold = new Float32Array(cols * rows); return null;
    }
    const th = Math.min(0.9, Settings.num('mlThresh') / 100), shift = pic ? pic.cols : (yaw - this.prevYaw) * cols / FOV;
    const vs = pic && kind !== 'pano' ? pic.rows : 0;
    // [WHY] A vertical shift takes its own path, so with none (every source but a picture
    // estimate that found one) the arithmetic is exactly what it was before.
    if (vs) return this.update2d(cur, cols, rows, shift, vs, th, yaw, dt);
    const res = new Float32Array(cols * rows), P = this.prev, hold = this.hold;
    if (kind === 'pano') {
      // Screen column c at heading yaw sits at panorama column f (as in the anchored mode).
      const cpd = cols / FOV, scale = cw / (360 * cpd);
      for (let c = 0; c < cols; c++) {
        const f = (yaw * cpd - cols / 2 + c + 0.5) * scale - 0.5, j = Math.floor(f), k = f - j;
        const x0 = ((j % cw) + cw) % cw, x1 = (x0 + 1) % cw;
        for (let r = 0; r < rows; r++) {
          const o = r * cw, d = Math.abs((cur[o + x0] - P[o + x0]) * (1 - k) + (cur[o + x1] - P[o + x1]) * k);
          res[r * cols + c] = d > th ? (d - th) / (1 - th) : 0;
        }
      }
    } else {
      for (let c = 0; c < cols; c++) {
        const f = c + shift;
        if (f < 0 || f > cols - 1) continue; // slid in from outside the view: nothing to compare with
        const j = Math.min(cols - 2, Math.floor(f)), k = f - j;
        for (let r = 0; r < rows; r++) {
          const o = r * cols, pred = P[o + j] * (1 - k) + P[o + j + 1] * k, d = Math.abs(cur[o + c] - pred);
          res[o + c] = d > th ? (d - th) / (1 - th) : 0;
        }
      }
    }
    // Hold: the earlier residual, moved by the same turn, fades with time constant HOLD.
    const fade = Math.exp(-Math.max(0, dt) / this.HOLD), out = new Float32Array(cols * rows);
    for (let c = 0; c < cols; c++) {
      const f = c + shift, j = Math.floor(f), k = f - j, in0 = j >= 0 && j < cols, in1 = j + 1 >= 0 && j + 1 < cols;
      for (let r = 0; r < rows; r++) {
        const o = r * cols, old = ((in0 ? hold[o + j] : 0) * (1 - k) + (in1 ? hold[o + j + 1] : 0) * k) * fade;
        // A faded trace under 0.04 is dropped, so the trace behind a moving thing stays short.
        out[o + c] = Math.max(res[o + c], old >= 0.04 ? old : 0);
      }
    }
    this.hold = out; this.prev.set(cur); this.prevYaw = yaw;
    return out;
  },
  // The view path with a vertical shift as well: the earlier picture (and the held residual)
  // read at (c + shift, r + vs), between cells, and cells with no earlier picture left silent.
  update2d(cur, cols, rows, shift, vs, th, yaw, dt) {
    const P = this.prev, hold = this.hold, res = new Float32Array(cols * rows), out = new Float32Array(cols * rows);
    const fade = Math.exp(-Math.max(0, dt) / this.HOLD);
    const at = (G, f, g) => {
      const j = Math.floor(f), k = f - j, i = Math.floor(g), m = g - i;
      const v = (jj, ii) => jj >= 0 && jj < cols && ii >= 0 && ii < rows ? G[ii * cols + jj] : 0;
      return (v(j, i) * (1 - k) + v(j + 1, i) * k) * (1 - m) + (v(j, i + 1) * (1 - k) + v(j + 1, i + 1) * k) * m;
    };
    for (let r = 0; r < rows; r++) {
      const g = r + vs, rowIn = g >= 0 && g <= rows - 1;
      for (let c = 0; c < cols; c++) {
        const f = c + shift, o = r * cols + c;
        if (rowIn && f >= 0 && f <= cols - 1) {
          const d = Math.abs(cur[o] - at(P, Math.min(cols - 1.000001, f), Math.min(rows - 1.000001, g)));
          res[o] = d > th ? (d - th) / (1 - th) : 0;
        }
        const old = at(hold, f, g) * fade;
        out[o] = Math.max(res[o], old >= 0.04 ? old : 0);
      }
    }
    this.hold = out; this.prev.set(cur); this.prevYaw = yaw;
    return out;
  },
  // Where the held residual is: its total (in cells at full strength) and its centre, 0 left to 1 right.
  where(g = this.hold) {
    if (!g) return { mass: 0, at: 0.5 };
    const cols = this.w, rows = this.h;
    let m = 0, mc = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const v = g[r * cols + c]; m += v; mc += v * c; }
    return { mass: m, at: m > 0 ? mc / m / Math.max(1, cols - 1) : 0.5 };
  },
  sideOf(at) { return at < 0.4 ? 'left' : at > 0.6 ? 'right' : 'ahead'; },
  /* "Moving thing on the left": only when ticked, never during a study block (it would give
     answers away), once a side has held for 400 ms, at most every 3 s, and the same side
     again only after 8 s. Polite, through the shared announcer. */
  MASS: 3, announce(now) {
    if (!Settings.on('mlSay') || !Engine.running || Study.running || !this.hold) { this.side = null; return; }
    const w = this.where(), side = w.mass >= this.MASS ? this.sideOf(w.at) : null;
    if (side !== this.side) { this.side = side; this.sideAt = now; return; }
    if (!side || now - this.sideAt < 400 || now - this.saidAt < 3000 || (side === this.saidSide && now - this.saidAt < 8000)) return;
    this.saidAt = now; this.saidSide = side;
    Announce.say(side === 'ahead' ? 'Moving thing ahead.' : `Moving thing on the ${side}.`, 'motionsay');
  },
  words() {
    const w = this.where();
    if (!this.hold || w.mass < this.MASS * 0.34) return 'nothing is moving beyond your own turning just now';
    const s = this.sideOf(w.at);
    return `something is moving ${s === 'ahead' ? 'ahead' : 'on the ' + s}`;
  }
};

/* ============ The picture's own shift: self-motion without a gyro ============ */
/* For the camera, a video file or a shared screen, with "estimate from the picture" chosen:
   each new frame of the view (after the crop) is read as a W × H grid of plain luminance,
   with no gamma, floor or inversion so dark detail still counts, and compared with the
   previous one by estimateShift (shift.js). The result is in fractions of the view, so the
   caller turns it into grid columns for the motion layer, or into degrees with the screen
   width in degrees. A frame the browser has not replaced (a still screen delivers none) is
   not compared: it counts as no shift. A confidence under MIN_CONF (a scene cut, a flash, a
   featureless picture) also counts as no shift, and is reported as such. */
export const PictureShift = {
  W: 160, H: 120, c: document.createElement('canvas'), g: null, prev: null,
  // The last result: fx, fy the shift as a fraction of the view's width and height (positive
  // rightward and downward), conf and confY, ok (confident enough to use), fresh (a new frame
  // was compared), ms the time it took, at when (page clock, ms).
  last: { fx: 0, fy: 0, conf: 0, confY: 0, ok: false, fresh: false, ms: 0 },
  reset() { this.prev = null; this.last = { fx: 0, fy: 0, conf: 0, confY: 0, ok: false, fresh: false, ms: 0 }; },
  lum(src) {
    const c = this.c, W = this.W, H = this.H;
    if (!this.g) { c.width = W; c.height = H; this.g = c.getContext('2d', { willReadFrequently: true }); }
    this.g.imageSmoothingEnabled = true; this.g.imageSmoothingQuality = 'medium';
    this.g.drawImage(src, 0, 0, W, H);
    const d = this.g.getImageData(0, 0, W, H).data, out = new Float32Array(W * H);
    for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
    return out;
  },
  // src: the view canvas, just drawn. fresh: a new video frame arrived since the last call.
  update(src, fresh, opt) {
    const t0 = performance.now();
    // [WHY] A repeated frame is no shift for this frame, but last keeps the newest real
    // comparison for the readout, which would otherwise flicker between it and nothing.
    if (!fresh && this.prev) return { fx: 0, fy: 0, conf: this.last.conf, confY: this.last.confY, ok: this.last.ok, fresh: false, ms: 0 };
    const cur = this.lum(src);
    let L = { fx: 0, fy: 0, conf: 0, confY: 0, ok: false, fresh: true, ms: 0 };
    if (this.prev) {
      const e = estimateShift(this.prev, cur, this.W, this.H, opt);
      const ok = e.conf >= MIN_CONF, okY = opt.vertical && e.confY >= MIN_CONF;
      L = { fx: ok ? e.dx / this.W : 0, fy: okY ? e.dy / this.H : 0, conf: e.conf, confY: e.confY, ok, fresh: true, ms: 0 };
    }
    this.prev = cur; L.ms = performance.now() - t0; L.at = t0; this.last = L;
    return L;
  }
};
