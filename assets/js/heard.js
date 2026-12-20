/* The "heard" picture, rebuilt from the sound of the last sweep, and the overlays drawn on
   both canvases: the field and cursors, split-ear seams and labels, the motion layer's
   stripes, the foveated sweep's ticks and the world-anchored outline. */

import { Engine } from './engine.js';
import { anchorYaw } from './motion.js';
import { Settings } from './profiles.js';
import { noSweep, Scanner, viewDegrees } from './scanner.js';
import { Stats } from './stats.js';
import { ScanSynth } from './synth.js';
import { FOV, VH, VW } from './util.js';

// The heard picture: painted column by column from the synth's events, drawn each frame.
export const Heard = {
  // cur: the column being drawn in this picture; vcur: where the sound is on the view now
  // (they differ only in the world-anchored mode, where the view turns under the sweep).
  c: document.createElement('canvas'), img: null, cols: 0, rows: 0, cur: -1, vcur: -1, w0: 0, w1: 63,
  // Split-ear streams: one cursor per stream (0 the left half, 1 the right), and each stream's columns.
  split: false, curs: [-1, -1], vcurs: [-1, -1], ranges: [[0, 31], [32, 63]],
  reset(cols, rows) {
    this.c.width = cols; this.c.height = rows; this.cols = cols; this.rows = rows;
    this.img = new ImageData(cols, rows);
    for (let i = 3; i < this.img.data.length; i += 4) this.img.data[i] = 255;
    this.w0 = 0; this.w1 = cols - 1; this.cur = this.vcur = -1;
    // The motion layer's residual as heard, one value per cell, drawn as an overlay; and
    // chord: the all-at-once picture is shown (no cursor).
    this.mimg = new Float32Array(cols * rows); this.chordOn = false;
  },
  // The motion layer's residual for one column (ev.m), or nothing when the layer is off.
  paintM(col, ev) {
    const m = this.mimg, n = this.cols, rows = this.rows;
    for (let r = 0; r < rows; r++) m[r * n + col] = ev && ev.m && r < ev.m.length ? ev.m[r] : 0;
  },
  col(col, a, scr, ev) {
    this.split = false; this.chordOn = false;
    this.vcur = scr == null ? col : Math.round(scr);
    // A world-anchored sweep can run past the field when you turn with it; those columns
    // are heard but have no place in this picture of the field at the sweep's start.
    if (col < 0 || col >= this.cols) { this.cur = -1; return; }
    this.paint(col, a, ev);
    this.cur = col;
  },
  // All at once: the whole pooled picture, refreshed every few blocks.
  chord(ev) {
    if (this.cols !== ev.cols || this.rows !== ev.rows) this.reset(ev.cols, ev.rows);
    const d = this.img.data, n = this.cols, ig = 1 / Settings.num('gamma'), only = !!ev.only;
    for (let i = 0; i < n * this.rows; i++) {
      const c = i % n, inField = c >= ev.w0 && c <= ev.w1, v = only ? 0 : Math.round(Math.pow(ev.img[i], ig) * 255), k = i * 4;
      if (inField) d[k] = d[k + 1] = d[k + 2] = v; else { d[k] = 14; d[k + 1] = 18; d[k + 2] = 26; }
      this.mimg[i] = ev.m && inField ? ev.m[i] : 0;
    }
    this.split = false; this.chordOn = true; this.w0 = ev.w0; this.w1 = ev.w1; this.cur = this.vcur = -1;
  },
  // Manual mode: no sweep, so the picture is a strip of the last columns heard, newest on
  // the right, scrolling left one column per column time (about one scan time across).
  manual(col, a, ev) {
    this.split = false; this.chordOn = false;
    const cols = Scanner.p ? Scanner.p.cols : this.cols;
    if (this.cols !== cols || this.rows !== a.length) this.reset(cols, a.length);
    const d = this.img.data, n = this.cols, ig = 1 / Settings.num('gamma'), only = ev && ev.only;
    for (let r = 0; r < this.rows; r++) {
      const row = r * n * 4;
      d.copyWithin(row, row + 4, row + n * 4);
      const v = only ? 0 : Math.round(Math.pow(a[r], ig) * 255), k = row + (n - 1) * 4;
      d[k] = d[k + 1] = d[k + 2] = v;
      this.mimg.copyWithin(r * n, r * n + 1, r * n + n); this.mimg[r * n + n - 1] = ev && ev.m ? ev.m[r] : 0;
    }
    this.w0 = 0; this.w1 = n - 1; this.cur = -1; this.vcur = col;
  },
  // Paint one column of the picture from a stream's amplitudes (black under "motion only",
  // which leaves out the main sound), and the motion layer's residual with it.
  paint(col, a, ev) {
    const d = this.img.data, rows = Math.min(this.rows, a.length), ig = 1 / Settings.num('gamma'), only = ev && ev.only;
    for (let r = 0; r < rows; r++) { const v = only ? 0 : Math.round(Math.pow(a[r], ig) * 255), k = (r * this.cols + col) * 4; d[k] = d[k + 1] = d[k + 2] = v; }
    this.paintM(col, ev);
  },
  scanSplit(ev) {
    if (!this.split) this.curs = [-1, -1];
    this.split = true; this.ranges[ev.stream] = [ev.w0, ev.w1];
    this.scan(ev.fw0, ev.fw1, false);
    if (ev.mode === 'anchor') {
      const d = this.img.data;
      for (let c = ev.w0; c <= ev.w1; c++) for (let r = 0; r < this.rows; r++) { const k = (r * this.cols + c) * 4; d[k] = d[k + 1] = d[k + 2] = 0; }
    }
  },
  colSplit(k, col, a, scr, ev) {
    this.split = true; this.chordOn = false;
    this.vcurs[k] = scr == null ? col : Math.round(scr);
    if (col < 0 || col >= this.cols) { this.curs[k] = -1; return; }
    this.paint(col, a, ev); this.curs[k] = col;
  },
  // Manual mode, split: each half of the picture is a strip of its own slice's recent columns.
  manualSplit(k, col, a, ev) {
    const cols = Scanner.p ? Scanner.p.cols : this.cols;
    if (this.cols !== cols || this.rows !== a.length) this.reset(cols, a.length);
    const d = this.img.data, n = this.cols, half = Math.floor(n / 2), lo = k ? half : 0, hi = k ? n - 1 : half - 1, ig = 1 / Settings.num('gamma'), only = ev && ev.only;
    for (let r = 0; r < this.rows; r++) {
      const row = r * n * 4;
      d.copyWithin(row + lo * 4, row + (lo + 1) * 4, row + (hi + 1) * 4);
      const v = only ? 0 : Math.round(Math.pow(a[r], ig) * 255), q = row + hi * 4;
      d[q] = d[q + 1] = d[q + 2] = v;
      this.mimg.copyWithin(r * n + lo, r * n + lo + 1, r * n + hi + 1); this.mimg[r * n + hi] = ev && ev.m ? ev.m[r] : 0;
    }
    this.chordOn = false;
    this.split = true; this.w0 = 0; this.w1 = n - 1; this.curs = [-1, -1]; this.vcurs[k] = col; this.ranges = [[0, half - 1], [half, n - 1]];
  },
  // A new sweep over the columns w0..w1: the columns outside the field are greyed.
  // clear: blank the field too, so a world-anchored sweep that ends early does not leave
  // the previous sweep's columns looking as if they were heard.
  scan(w0, w1, clear) {
    this.w0 = w0; this.w1 = w1;
    const d = this.img.data;
    for (let c = 0; c < this.cols; c++) {
      const inField = c >= w0 && c <= w1;
      if (inField && !clear) continue;
      const v = inField ? [0, 0, 0] : [14, 18, 26];
      for (let r = 0; r < this.rows; r++) { const k = (r * this.cols + c) * 4; d[k] = v[0]; d[k + 1] = v[1]; d[k + 2] = v[2]; this.mimg[r * this.cols + c] = 0; }
    }
  },
  draw(g) {
    g.fillStyle = '#000'; g.fillRect(0, 0, VW, VH);
    if (!Engine.running) {
      g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '14px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText('Press Start sound', VW / 2, VH / 2); return;
    }
    this.c.getContext('2d').putImageData(this.img, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.c, 0, 0, VW, VH);
    overlay(g, this.cur, this.cols, this.w0, this.w1, this.split ? { curs: this.curs, ranges: this.ranges } : null);
    motionOverlay(g, this.mimg, this.cols, this.rows);
    if (!this.chordOn) foveaTicks(g, this.cols);
  }
};

/* The motion layer in the rebuilt picture: every cell whose residual was heard is striped
   (yellow and black diagonal stripes, which read on both black and white cells), and the
   striped area is labelled "moving" in text, so it never relies on colour. */
let stripePattern = null;
function motionOverlay(g, m, cols, rows) {
  if (!m || !Scanner.p || !Scanner.p.ml) return;
  const cw = VW / cols, ch = VH / rows;
  if (!stripePattern) {
    const c = document.createElement('canvas'); c.width = c.height = 6;
    const q = c.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, 6, 6);
    q.strokeStyle = '#ffd166'; q.lineWidth = 2; q.beginPath(); q.moveTo(-1, 7); q.lineTo(7, -1); q.moveTo(-4, 4); q.lineTo(4, -4); q.moveTo(2, 10); q.lineTo(10, 2); q.stroke();
    stripePattern = g.createPattern(c, 'repeat');
  }
  let n = 0, sx = 0, sy = 0;
  g.save(); g.fillStyle = stripePattern;
  for (let c = 0; c < cols; c++) {
    let r0 = -1;
    for (let r = 0; r <= rows; r++) {
      const on = r < rows && m[r * cols + c] > 0.05;
      if (on) { n++; sx += c; sy += r; if (r0 < 0) r0 = r; }
      else if (r0 >= 0) { g.fillRect(c * cw, r0 * ch, Math.max(2, cw), (r - r0) * ch); r0 = -1; }
    }
  }
  g.restore();
  if (!n) return;
  const x = Math.max(30, Math.min(VW - 30, (sx / n + 0.5) * cw)), y = Math.max(12, Math.min(VH - 30, (sy / n) * ch - 14));
  g.save(); g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillStyle = '#000'; g.fillRect(x - 28, y - 11, 56, 16);
  g.fillStyle = '#ffd166'; g.fillText('moving', x, y + 1); g.restore();
}
/* A foveated sweep in the rebuilt picture: the picture is laid out by time (one step per
   column), so the centre looks magnified. Ticks along the top mark every 5° of the view,
   closer together where the sweep is fast, with "5° ticks" in the corner. */
function foveaTicks(g, cols) {
  const p = Scanner.p;
  if (!p || !p.fovea || noSweep(p.mode) || !Engine.running) return;
  const streams = Heard.split ? (ScanSynth.fovDense(p.spat) ? Heard.ranges.map((R, k) => ({ lo: R[0], hi: R[1], dir: Stats.streams[k].dir, dense: ScanSynth.fovDense(p.spat) })) : [])
    : [{ lo: Heard.w0, hi: Heard.w1, dir: Stats.dir || 1, dense: 'mid' }];
  if (!streams.length) return;
  const cw = VW / cols;
  g.save(); g.lineWidth = 1;
  for (const S of streams) {
    const K = S.hi - S.lo + 1, pos = [];
    for (let i = 0; i < K; i++) pos.push(ScanSynth.fovPos(i, S.lo, S.hi, S.dir, p.fovea, S.dense));
    for (let deg = -30; deg <= 30; deg += 5) {
      const x = (deg / FOV + 0.5) * cols - 0.5;
      // The step (fractional) that plays screen column x, between the two steps around it.
      let t = -1;
      for (let i = 0; i + 1 < K; i++) {
        const a = pos[i], b = pos[i + 1];
        if ((x - a) * (x - b) <= 0 && a !== b) { t = i + (x - a) / (b - a); break; }
      }
      if (t < 0) continue;
      const cc = (S.dir > 0 ? S.lo + t : S.hi - t) + 0.5;
      g.fillStyle = '#000'; g.fillRect(cc * cw - 2, 0, 4, deg === 0 ? 14 : 9);
      g.fillStyle = '#fff'; g.fillRect(cc * cw - 1, 0, 2, deg === 0 ? 13 : 8);
    }
  }
  g.font = '11px system-ui, sans-serif'; g.textAlign = 'right'; g.fillStyle = '#000'; g.fillRect(VW - 58, VH - 34, 56, 15);
  g.fillStyle = '#fff'; g.fillText('5° ticks', VW - 5, VH - 22);
  g.restore();
}

/* split: { curs: [left, right], ranges } draws one cursor per stream, each tagged L or R
   (the left and right halves of the picture), and a dashed line at the centre seam. */
export function overlay(g, cur, cols, w0, w1, split) {
  const cw = VW / cols, partial = w0 > 0 || w1 < cols - 1;
  if (partial) {
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.fillRect(0, 0, w0 * cw, VH);
    g.fillRect((w1 + 1) * cw, 0, VW - (w1 + 1) * cw, VH);
    g.strokeStyle = 'rgba(110,170,255,.9)'; g.lineWidth = 1;
    g.strokeRect(w0 * cw + 0.5, 0.5, (w1 - w0 + 1) * cw - 1, VH - 1);
  }
  if (cur >= 0 && cur < cols) { g.fillStyle = 'rgba(255,90,95,.9)'; g.fillRect(cur * cw, 0, Math.max(2, cw), VH); }
  if (!split) return;
  const seam = ((split.ranges[0][1] + 1) + split.ranges[1][0]) / 2 * cw;
  g.save(); g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(seam, 0); g.lineTo(seam, VH); g.stroke(); g.restore();
  g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
  split.curs.forEach((c, k) => {
    if (c < 0 || c >= cols) return;
    const col = k ? '#5ac8ff' : '#ff6b70', x = c * cw;
    g.fillStyle = col; g.fillRect(x, 0, Math.max(2, cw), VH);
    g.fillStyle = '#000'; g.fillRect(x + cw / 2 - 8, VH - 18, 16, 16);
    g.fillStyle = col; g.fillText(k ? 'R' : 'L', x + cw / 2, VH - 5);
  });
}


/* World-anchored: outline the directions the current sweep is tied to, where they sit on
   the view now, so turning visibly slides them across. Dashed, with a text tag, never colour alone. */
export function anchorOverlay(g) {
  if (!Engine.running) return;
  // Split-ear streams: one outline per stream, each over its own directions.
  const tracks = Heard.split ? Stats.streams : [Stats];
  tracks.forEach((T, k) => {
    if (T.mode !== 'anchor' || T.yaw0 == null) return;
    const cols = T.nCols, cw = VW / cols, shift = (anchorYaw() - T.yaw0) * cols / viewDegrees();
    const x0 = (T.w0 - shift) * cw, x1 = (T.w1 + 1 - shift) * cw;
    g.save(); g.setLineDash([6, 4]); g.strokeStyle = 'rgba(255,214,102,.95)'; g.lineWidth = 2;
    g.strokeRect(x0 + 1, 3, x1 - x0 - 2, VH - 6);
    g.setLineDash([]); g.fillStyle = 'rgba(255,214,102,.95)'; g.font = '11px system-ui, sans-serif';
    g.textAlign = 'left'; g.fillText(Heard.split ? `anchored ${k ? 'R' : 'L'}` : 'anchored', Math.max(4, Math.min(VW - 70, x0 + 4)), 14 + 13 * k);
    g.restore();
  });
}
