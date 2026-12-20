/* The scan synthesiser, ScanSynth: turns brightness grids into stereo samples for every scan
   mode (frame snapshot, live column, world-anchored, manual and all at once), split-ear
   streams, the foveated centre and the motion layer. It uses no page or DOM, so the
   AudioWorklet processor (worklet.js) and the ScriptProcessor fallback (engine.js) run the
   same code. */

/* Modes: 'frame' plays every column of a sweep from the picture latched at its start;
   'live' takes each column from the newest picture; 'anchor' (world-anchored) fixes each
   column to a world direction when the sweep begins, using the heading sent with every
   picture, and reads that direction from the newest picture (or from the 360° panorama
   when one is sent), so turning changes how fast the sweep crosses the scene.
   'manual' (centre slice) has no sweep at all: one column, the centre by default, plays
   continuously from the newest picture, re-read every column time, and your own turning
   does the scanning. */
export class ScanSynth {
  // The all-at-once block length, its picture-report interval in blocks, its loudness ceiling
  // (RMS per ear, before the final tanh), and the motion layer's tremolo rate.
  static CHORD_MS = 20; static CHORD_SHOW = 5; static CHORD_RMS = 0.2; static ML_TREM_HZ = 32;
  constructor(sr) {
    this.sr = sr; this.TL = 4096;
    this.tab = new Float32Array(this.TL + 1);
    for (let i = 0; i <= this.TL; i++) this.tab[i] = Math.sin(2 * Math.PI * i / this.TL);
    this.frame = null; this.fw = 0; this.fh = 0; this.stamp = 0;
    this.latched = null; this.lw = 0; this.lh = 0; this.lstamp = 0;
    // Heading in degrees (unwrapped) of the newest picture, and at the start of the sweep.
    this.yaw = 0; this.yaw0 = 0;
    // Optional 360° panorama grid for the world-anchored mode in the virtual room.
    this.pano = null; this.pw = 0; this.pht = 0; this.pstamp = 0;
    // Sweep direction: +1 runs left to right, -1 right to left. dirNext is used from the next sweep.
    // Right-to-left scanning is also an option of The vOICe for Windows (Control+Alt+L).
    this.dir = 1; this.dirNext = 1; this.restarted = false;
    this.pend = null; this.needScan = true; this.col = 0; this.s = 1e9;
    this.tickN = 0; this.tick0 = 1;
    this.glf = this.glt = this.grf = this.grt = Math.SQRT1_2;
    this.emit = () => {};
    this.p = null;
    // Defaults after The vOICe: a 1 s scan, 500 to 5000 Hz and 64 rows (its documentation),
    // and 64 columns as in Meijer (1992), IEEE Trans. Biomed. Eng. 39(2), 112-121.
    this.apply({ cols: 64, rows: 64, T: 1, fl: 500, fh: 5000, mode: 'frame', w0: 0, w1: 63, tick: true, fov: 66, pano: false });
  }
  apply(p) {
    const rows = p.rows, prevSpat = this.p && this.p.split ? this.p.spat : null;
    if (!this.p || this.p.rows !== rows) {
      this.ph = new Float64Array(rows);
      for (let r = 0; r < rows; r++) this.ph[r] = Math.random() * this.TL;
      this.af = new Float32Array(rows); this.at = new Float32Array(rows); this.inc = new Float64Array(rows);
    }
    this.p = p;
    const fh = Math.min(p.fh, this.sr * 0.45), fl = Math.max(20, Math.min(p.fl, fh * 0.95));
    // Pitch map: The vOICe's exponential scale, top row highest (Meijer, 1992).
    for (let r = 0; r < rows; r++) {
      const f = rows > 1 ? fl * Math.pow(fh / fl, (rows - 1 - r) / (rows - 1)) : Math.sqrt(fl * fh);
      this.inc[r] = f / this.sr * this.TL;
    }
    this.colLen = Math.max(16, Math.round(p.T / p.cols * this.sr));
    this.rampLen = Math.max(1, Math.min(Math.round(0.002 * this.sr), this.colLen >> 1));
    this.norm = 2 / Math.sqrt(rows);
    // Entering or leaving the alternating split pattern starts both halves afresh.
    if (this.ss && p.split && prevSpat != null && (prevSpat === 'alternate') !== (p.spat === 'alternate')) for (const st of this.ss) st.need = true;
    // [WHY] Split state is set up only when split is on, so the unsplit path draws no
    // extra random numbers and stays sample-for-sample what it was before split existed.
    if (p.split) this.applySplit(p);
    // [WHY] The same holds for the further options: the all-at-once mode, the motion layer and
    // the foveated centre each change nothing unless their own keys are in the parameters.
    if (p.mode === 'chord') this.applyChord(p);
    if (p.ml) {
      const banks = [this].concat(p.split && this.ss ? this.ss : []);
      for (const b of banks) if (!b.rat || b.rat.length !== rows) { b.raf = new Float32Array(rows); b.rat = new Float32Array(rows); }
    }
    // ext: the extended sample path (motion layer or all-at-once) instead of the original one.
    this.ext = !!p.ml || p.mode === 'chord';
  }
  setParams(p) { this.pend = p; }
  setFrame(d, w, h, t, yaw) { this.frame = d; this.fw = w; this.fh = h; this.stamp = t; if (yaw != null) this.yaw = yaw; }
  setPano(d, w, h, t) { this.pano = d; this.pw = w; this.pht = h; this.pstamp = t; }
  // The motion layer's residual grid: what changed beyond your own turning, in view columns.
  setResid(d, w, h) { this.res = d; this.rw = w; this.rh = h; }
  // Start a new sweep at once, from the edge given by dir, cutting the current one short.
  restart(dir) {
    if (dir) this.dirNext = dir; this.needScan = true; this.restarted = true; this.s = this.colLen;
    if (this.ss) for (const st of this.ss) { st.need = true; st.restarted = true; }
  }
  // Set the direction for the next sweep without cutting the current one.
  setDir(dir) { this.dirNext = dir < 0 ? -1 : 1; }
  // Screen column played as sweep step i: from w0 rightward, or from w1 leftward.
  colAt(i) { return this.dir > 0 ? this.p.w0 + i : this.p.w1 - i; }
  // Columns per degree of heading, so a heading change can be compared with column positions.
  colsPerDeg() { return this.p.cols / (this.p.fov || 66); }
  beginScan(now) {
    if (this.pend) { this.apply(this.pend); this.pend = null; }
    this.needScan = false; this.col = 0;
    this.dir = this.dirNext; this.yaw0 = this.yaw;
    this.latched = this.frame; this.lw = this.fw; this.lh = this.fh; this.lstamp = this.stamp;
    // The click at each sweep start, after The vOICe's synchronisation click (Meijer, 1992).
    this.tickN = this.tick0 = this.p.tick ? Math.round(0.003 * this.sr) : 0;
    const p = this.p, restart = this.restarted; this.restarted = false;
    this.emit({ type: 'scan', t: now, w0: p.w0, w1: p.w1, cols: p.cols, rows: p.rows, mode: p.mode, T: p.T, dir: this.dir, restart, yaw0: this.yaw0 });
  }
  // Where step i of a world-anchored sweep sits on the screen now, in columns.
  anchorScreen(i) {
    const p = this.p, c = p.fovea ? ScanSynth.fovPos(i, p.w0, p.w1, this.dir, p.fovea, 'mid') : this.colAt(i);
    return c - (this.yaw - this.yaw0) * this.colsPerDeg();
  }
  // A frame or live sweep ends after its K columns. A world-anchored sweep ends when its
  // fixed direction has crossed the far edge of the field as the view stands now, or
  // after 3 K columns, in case you turn with the sweep as fast as it runs and it never would.
  sweepDone() {
    const p = this.p, K = p.w1 - p.w0 + 1;
    // aend 'fixed': an anchored sweep keeps the usual length and rhythm, over the
    // directions it started on; only 'edge' (the default) lets turning change the length.
    if (p.mode !== 'anchor' || p.aend === 'fixed') return this.col > K - 1;
    if (this.col >= 3 * K) return true;
    const scr = this.anchorScreen(this.col);
    return this.dir > 0 ? scr > p.w1 + 0.5 : scr < p.w0 - 0.5;
  }
  startColumn(now) {
    // Switching split on or off applies at once, and every stream starts a fresh sweep.
    if (this.pend && !!this.pend.split !== !!this.p.split) {
      this.apply(this.pend); this.pend = null; this.needScan = true;
      if (this.ss) for (const st of this.ss) st.need = true;
    }
    // The all-at-once mode has no sweep either: changes into or out of it apply at once,
    // and leaving it begins fresh sweeps.
    if (this.pend && (this.pend.mode === 'chord') !== (this.p.mode === 'chord')) {
      const leaving = this.p.mode === 'chord';
      this.apply(this.pend); this.pend = null;
      if (leaving) { this.needScan = true; if (this.ss) for (const st of this.ss) st.need = true; }
    }
    if (this.p.mode === 'chord') { this.chordColumn(now); return; }
    if (this.p.split) { this.splitColumn(now); return; }
    // Manual mode has no sweep start to wait for, so a change into or out of it applies
    // at once; leaving it begins a fresh sweep. Changes between the other modes still
    // wait for the next sweep, exactly as before.
    if (this.pend && (this.pend.mode === 'manual' || this.p.mode === 'manual')) {
      const leaving = this.p.mode === 'manual' && this.pend.mode !== 'manual';
      this.apply(this.pend); this.pend = null;
      if (leaving) this.needScan = true;
    }
    if (this.p.mode === 'manual') { this.manualColumn(now); return; }
    if (this.needScan) this.beginScan(now);
    else { this.col++; if (this.sweepDone()) this.beginScan(now); }
    const p = this.p, mode = p.mode, live = mode !== 'frame', rows = p.rows;
    let src = live ? this.frame : this.latched, w = live ? this.fw : this.lw, h = live ? this.fh : this.lh;
    let st = live ? this.stamp : this.lstamp;
    const c = this.colAt(this.col);
    // fx: the screen position this step reads, fractional when the centre is foveated.
    const fx = p.fovea ? ScanSynth.fovPos(this.col, p.w0, p.w1, this.dir, p.fovea, 'mid') : c;
    let x = -1, scr = p.fovea ? fx : c, out = false, x1 = -1, k1 = 0;
    if (mode === 'anchor') {
      scr = this.anchorScreen(this.col);
      if (p.pano && this.pano && this.pw) {
        // The panorama's column j covers world headings [j, j+1) × 360 / pw, measured so
        // that screen column c at heading yaw lands on pano column (yaw·cols/fov − cols/2 + c).
        // Read between the two nearest panorama columns, by their centres, so the panorama
        // and the view agree to a fraction of a column (picking one column put object
        // edges up to half a column off what the frame and live modes play).
        const P = 360 * this.colsPerDeg(), u = this.yaw0 * this.colsPerDeg() - p.cols / 2 + fx + 0.5;
        src = this.pano; w = this.pw; h = this.pht; st = this.pstamp;
        const f = u * w / P - 0.5, j = Math.floor(f);
        x = ((j % w) + w) % w; x1 = (x + 1) % w; k1 = f - j;
      } else {
        // Camera or video: only what is on the screen now can be heard. A direction that
        // has left the view is silent.
        const k = Math.round(scr);
        if (k >= 0 && k < p.cols && src && w && h) x = Math.min(w - 1, Math.floor(k * w / p.cols));
        else out = true;
      }
    } else if (src && w && h) {
      if (p.fovea) {
        // Read between the two nearest columns, so a step between columns hears both.
        const xf = Math.min(w - 1, Math.max(0, fx * w / p.cols));
        x = Math.floor(xf); x1 = Math.min(w - 1, x + 1); k1 = xf - x;
      } else x = Math.min(w - 1, Math.floor(c * w / p.cols));
    }
    this.af.set(this.at);
    if (x >= 0 && src && h) {
      if (x1 >= 0) for (let r = 0; r < rows; r++) { const y = Math.min(h - 1, Math.floor(r * h / rows)); this.at[r] = src[y * w + x] * (1 - k1) + src[y * w + x1] * k1; }
      else for (let r = 0; r < rows; r++) { const y = Math.min(h - 1, Math.floor(r * h / rows)); this.at[r] = src[y * w + x]; }
    } else this.at.fill(0);
    // Stereo follows where the sound is on the screen, as in The vOICe's stereo soundscapes:
    // the played column, or for a world-anchored sweep where its direction sits now, held
    // at the edges.
    const pos = mode === 'anchor' ? Math.min(p.cols - 1, Math.max(0, scr)) : p.fovea ? fx : c;
    const pan = p.cols > 1 ? pos / (p.cols - 1) : 0.5;
    this.glf = this.glt; this.grf = this.grt;
    this.glt = Math.cos(pan * Math.PI / 2); this.grt = Math.sin(pan * Math.PI / 2);
    this.s = 0;
    const ev = { type: 'col', col: c, scr, out, age: out ? null : src ? now - st : 0, a: this.at.slice() };
    if (p.fovea) ev.x = mode === 'anchor' ? fx : scr;
    if (p.ml) { this.readResid(this, out ? null : scr); ev.m = this.rat.slice(); ev.only = !!p.ml.only; }
    this.emit(ev);
  }
  // One block of the manual mode, after the Manual Scan option of The vOICe for Windows:
  // the slice column at mpos (0 left, 1 right, 0.5 centre), read from the newest picture
  // and panned to where it sits on the screen. No click.
  manualColumn(now) {
    const p = this.p, rows = p.rows, src = this.frame, w = this.fw, h = this.fh;
    const pos = p.mpos == null ? 0.5 : p.mpos;
    const c = Math.max(0, Math.min(p.cols - 1, Math.round(pos * (p.cols - 1))));
    this.af.set(this.at);
    if (src && w && h) {
      const x = Math.min(w - 1, Math.floor(c * w / p.cols));
      for (let r = 0; r < rows; r++) { const y = Math.min(h - 1, Math.floor(r * h / rows)); this.at[r] = src[y * w + x]; }
    } else this.at.fill(0);
    const pan = p.cols > 1 ? c / (p.cols - 1) : 0.5;
    this.glf = this.glt; this.grf = this.grt;
    this.glt = Math.cos(pan * Math.PI / 2); this.grt = Math.sin(pan * Math.PI / 2);
    this.s = 0;
    const ev = { type: 'col', col: c, scr: c, out: false, manual: true, age: src ? now - this.stamp : 0, a: this.at.slice() };
    if (p.ml) { this.readResid(this, c); ev.m = this.rat.slice(); ev.only = !!p.ml.only; }
    this.emit(ev);
  }
  // The motion layer's amplitudes for one bank (this, or a split stream) at screen position
  // pos (fractional columns), read between the two nearest residual columns; null is silent.
  readResid(b, pos) {
    const rows = this.p.rows, R = this.res, w = this.rw, h = this.rh;
    b.raf.set(b.rat);
    if (pos == null || !R || !w || !h || pos < -0.5 || pos > this.p.cols - 0.5) { b.rat.fill(0); return; }
    const xf = Math.min(w - 1, Math.max(0, pos * w / this.p.cols)), x = Math.floor(xf), x1 = Math.min(w - 1, x + 1), k = xf - x;
    for (let r = 0; r < rows; r++) { const y = Math.min(h - 1, Math.floor(r * h / rows)); b.rat[r] = R[y * w + x] * (1 - k) + R[y * w + x1] * k; }
  }
  /* ---------- Foveated centre ----------
     A denser centre, as in the graded resolution of the PSVA (Capelle, Trullemans, Arno and
     Veraart, 1998), here given in time across the sweep rather than in pixel size.
     A sweep of K steps over the columns lo..hi normally plays step i at column lo + i (or
     hi - i leftward). With foveation of strength a (0 < a < 1) step i plays the fractional
     column reached by the warp g(s) = s (1 - a + a s²), which is odd, rises from -1 to 1, and
     is a times flatter at 0: steps near the dense point are 1 - a columns apart and steps at
     the far end 1 + 2a, so the centre gets 1 / (1 - a) times the time and the samples per
     degree, while the sweep keeps its K steps and so its time. dense:
       'mid'   densest at the field centre (the single sweep): s = 2 (i + ½) / K - 1;
       'start' densest where the sweep begins (split outward and alternating): s = (i + ½) / K;
       'end'   densest where it ends (split inward): the mirror of 'start'.
     With a = 0 every case gives lo + i exactly. */
  static fovPos(i, lo, hi, dir, a, dense) {
    const K = hi - lo + 1, g = s => s * (1 - a + a * s * s);
    const d = dense === 'mid' ? (g(2 * (i + 0.5) / K - 1) + 1) * K / 2 : dense === 'start' ? g((i + 0.5) / K) * K : K - g(1 - (i + 0.5) / K) * K;
    return dir > 0 ? lo + d - 0.5 : hi + 0.5 - d;
  }
  // Which end of a split stream is densest: the centre, so where it starts (outward,
  // alternating) or where it ends (inward). Parallel streams are not foveated.
  static fovDense(spat) { return spat === 'inward' ? 'end' : spat === 'parallel' ? null : 'start'; }
  /* ---------- Split-ear ("bifocal") streams ----------
     With p.split the field is cut at its centre into a left and a right half, and each half
     is its own stream, played at the same time as the other: the left half in the left ear
     and the right half in the right ear (p.scross swaps the ears). Both streams step on the
     same column clock, but each keeps its own sweep: its own direction, frame latch (frame
     snapshot), heading at the sweep start (world-anchored) and end test, so in the
     world-anchored mode one stream can finish before the other.
     p.spat: 'outward' (centre to edges; 'mirrored' is the same), 'inward', 'parallel'.
     p.sov: centre overlap (+) or gap (−) as a percentage of the field width.
     p.stime: 'half' keeps the column time, so the field is heard in half the time;
       'same' doubles the column time, so a sweep takes as long as an unsplit one.
     p.sstereo: 'half' pans each stream within its own side; 'hard' sends it to one ear only.
     p.stell: 'pitch' raises the right half by p.ssemi semitones; 'timbre' gives it a
       second partial. p.mposL, p.mposR: the two slices of the manual mode. */
  static splitRanges(p) {
    const w0 = p.w0, w1 = p.w1, K = w1 - w0 + 1, mid = w0 + Math.floor(K / 2);
    const o = Math.round((p.sov || 0) / 100 * K / 2);
    let aHi = Math.min(w1, mid - 1 + o), bLo = Math.max(w0, mid - o);
    if (K < 2) { aHi = w0; bLo = w1; }
    aHi = Math.max(w0, aHi); bLo = Math.min(w1, bLo);
    const pat = p.spat === 'parallel' || p.spat === 'inward' ? p.spat : 'outward';
    const dirs = pat === 'inward' ? [1, -1] : pat === 'parallel' ? [1, 1] : [-1, 1];
    return [{ lo: w0, hi: aHi, dir: dirs[0] }, { lo: bLo, hi: w1, dir: dirs[1] }];
  }
  applySplit(p) {
    const rows = p.rows, TL = this.TL;
    if (!this.ss) this.ss = [0, 1].map(() => ({ need: true, restarted: false, col: 0, dir: 1, lo: 0, hi: 0, yaw0: 0,
      latched: null, lw: 0, lh: 0, lstamp: 0, ph: null, af: null, at: null, inc: null, tab: null,
      glf: Math.SQRT1_2, glt: Math.SQRT1_2, grf: Math.SQRT1_2, grt: Math.SQRT1_2 }));
    if (p.stell === 'timbre' && !this.tab2) {
      // A fundamental plus half-strength octave, scaled to the plain sine's loudness (RMS).
      const g = Math.SQRT1_2 / Math.sqrt(0.5 + 0.125);
      this.tab2 = new Float32Array(TL + 1);
      for (let i = 0; i <= TL; i++) this.tab2[i] = g * (Math.sin(2 * Math.PI * i / TL) + 0.5 * Math.sin(4 * Math.PI * i / TL));
    }
    const up = p.stell === 'pitch' ? Math.pow(2, (p.ssemi || 0) / 12) : 1;
    this.ss.forEach((st, k) => {
      if (!st.ph || st.ph.length !== rows) {
        st.ph = new Float64Array(rows); for (let r = 0; r < rows; r++) st.ph[r] = Math.random() * TL;
        st.af = new Float32Array(rows); st.at = new Float32Array(rows);
      }
      st.inc = new Float64Array(rows);
      for (let r = 0; r < rows; r++) st.inc[r] = k ? Math.min(this.inc[r] * up, 0.45 * TL) : this.inc[r];
      st.tab = k && p.stell === 'timbre' ? this.tab2 : this.tab;
    });
    if (p.stime === 'same') {
      this.colLen = Math.max(16, Math.round(2 * p.T / p.cols * this.sr));
      this.rampLen = Math.max(1, Math.min(Math.round(0.002 * this.sr), this.colLen >> 1));
    }
  }
  streamColAt(st, i) { return st.dir > 0 ? st.lo + i : st.hi - i; }
  streamScreen(st, i) {
    const p = this.p, dense = p.fovea ? ScanSynth.fovDense(p.spat) : null;
    return (dense ? ScanSynth.fovPos(i, st.lo, st.hi, st.dir, p.fovea, dense) : this.streamColAt(st, i)) - (this.yaw - st.yaw0) * this.colsPerDeg();
  }
  streamDone(st) {
    const p = this.p, K = st.hi - st.lo + 1;
    if (p.mode !== 'anchor' || p.aend === 'fixed') return st.col > K - 1;
    if (st.col >= 3 * K) return true;
    const scr = this.streamScreen(st, st.col);
    return st.dir > 0 ? scr > st.hi + 0.5 : scr < st.lo - 0.5;
  }
  // Stereo position, 0 left to 1 right, of a stream playing screen position pos in [lo, hi].
  splitPan(k, pos, lo, hi) {
    const p = this.p, side = p.scross ? 1 - k : k;
    if (p.sstereo === 'hard') return side;
    const f = hi > lo ? Math.min(1, Math.max(0, (pos - lo) / (hi - lo))) : 0.5;
    return side === 0 ? 0.4 * f : 0.6 + 0.4 * f;
  }
  beginStream(k, now) {
    // Other setting changes wait for a sweep start, as they do unsplit; changes into or out
    // of split or the manual mode are taken at the top of the column instead.
    if (this.pend && this.pend.split && (this.pend.mode === 'manual') === (this.p.mode === 'manual')) { this.apply(this.pend); this.pend = null; }
    const p = this.p, st = this.ss[k], R = ScanSynth.splitRanges(p)[k];
    st.need = false; st.col = 0; st.lo = R.lo; st.hi = R.hi;
    st.dir = p.spat === 'parallel' ? this.dirNext : R.dir;
    st.yaw0 = this.yaw;
    st.latched = this.frame; st.lw = this.fw; st.lh = this.fh; st.lstamp = this.stamp;
    const restart = st.restarted; st.restarted = false; this.restarted = false;
    this.emit({ type: 'scan', stream: k, t: now, w0: st.lo, w1: st.hi, fw0: p.w0, fw1: p.w1, cols: p.cols, rows: p.rows, mode: p.mode,
      T: p.T, tau: this.colLen / this.sr, dir: st.dir, restart, yaw0: st.yaw0 });
  }
  splitColumn(now) {
    if (this.pend && (this.pend.mode === 'manual' || this.p.mode === 'manual')) {
      const leaving = this.p.mode === 'manual' && this.pend.mode !== 'manual';
      this.apply(this.pend); this.pend = null;
      if (leaving) for (const st of this.ss) st.need = true;
    }
    this.needScan = false;
    const manual = this.p.mode === 'manual', alt = !manual && this.p.spat === 'alternate';
    let began = false;
    if (alt) {
      // Alternating: one half at a time, each sweeping outward from the centre, then the
      // other. A restart begins with the left half, or the right one when the next sweep
      // is set to run right to left (restarts toward a right turn).
      const ss = this.ss;
      if (ss[0].need || ss[1].need) { this.altK = this.dirNext < 0 ? 1 : 0; ss[0].need = ss[1].need = false; this.beginStream(this.altK, now); began = true; }
      else { const st = ss[this.altK | 0]; st.col++; if (this.streamDone(st)) { this.altK = 1 - (this.altK | 0); this.beginStream(this.altK, now); began = true; } }
    } else if (!manual) for (let k = 0; k < 2; k++) {
      const st = this.ss[k];
      if (st.need) { this.beginStream(k, now); began = true; }
      else { st.col++; if (this.streamDone(st)) { this.beginStream(k, now); began = true; } }
    }
    const p = this.p, rows = p.rows, cols = p.cols;
    const dense = p.fovea && !manual ? ScanSynth.fovDense(p.spat) : null;
    if (began) this.tickN = this.tick0 = p.tick ? Math.round(0.003 * this.sr) : 0;
    const half = Math.floor(cols / 2);
    for (let k = 0; k < 2; k++) {
      const st = this.ss[k];
      if (alt && k !== (this.altK | 0)) {
        // The resting half falls silent (ramped, like any column change) and sends nothing.
        st.af.set(st.at); st.at.fill(0);
        if (p.ml && st.rat) { st.raf.set(st.rat); st.rat.fill(0); }
        continue;
      }
      let src, w, h, stamp, c, scr, x = -1, x1 = -1, k1 = 0, out = false, lo, hi, fx;
      if (manual) {
        const pos = k ? (p.mposR == null ? 2 / 3 : p.mposR) : (p.mposL == null ? 1 / 3 : p.mposL);
        c = scr = Math.max(0, Math.min(cols - 1, Math.round(pos * (cols - 1))));
        src = this.frame; w = this.fw; h = this.fh; stamp = this.stamp;
        lo = k ? half : 0; hi = k ? cols - 1 : half - 1;
        if (src && w && h) x = Math.min(w - 1, Math.floor(c * w / cols));
      } else {
        const live = p.mode !== 'frame';
        src = live ? this.frame : st.latched; w = live ? this.fw : st.lw; h = live ? this.fh : st.lh;
        stamp = live ? this.stamp : st.lstamp;
        c = scr = this.streamColAt(st, st.col); lo = st.lo; hi = st.hi;
        if (dense) scr = fx = ScanSynth.fovPos(st.col, lo, hi, st.dir, p.fovea, dense);
        if (p.mode === 'anchor') {
          scr = this.streamScreen(st, st.col);
          if (p.pano && this.pano && this.pw) {
            const P = 360 * this.colsPerDeg(), u = st.yaw0 * this.colsPerDeg() - cols / 2 + (dense ? fx : c) + 0.5;
            src = this.pano; w = this.pw; h = this.pht; stamp = this.pstamp;
            const f = u * w / P - 0.5, j = Math.floor(f);
            x = ((j % w) + w) % w; x1 = (x + 1) % w; k1 = f - j;
          } else {
            const kk = Math.round(scr);
            if (kk >= 0 && kk < cols && src && w && h) x = Math.min(w - 1, Math.floor(kk * w / cols));
            else out = true;
          }
        } else if (src && w && h) {
          if (dense) { const xf = Math.min(w - 1, Math.max(0, fx * w / cols)); x = Math.floor(xf); x1 = Math.min(w - 1, x + 1); k1 = xf - x; }
          else x = Math.min(w - 1, Math.floor(c * w / cols));
        }
      }
      st.af.set(st.at);
      if (x >= 0 && src && h) {
        for (let r = 0; r < rows; r++) {
          const y = Math.min(h - 1, Math.floor(r * h / rows));
          st.at[r] = x1 >= 0 ? src[y * w + x] * (1 - k1) + src[y * w + x1] * k1 : src[y * w + x];
        }
      } else st.at.fill(0);
      const pos = p.mode === 'anchor' ? Math.min(cols - 1, Math.max(0, scr)) : dense ? fx : c;
      const pan = this.splitPan(k, pos, lo, hi);
      st.glf = st.glt; st.grf = st.grt;
      st.glt = Math.cos(pan * Math.PI / 2); st.grt = Math.sin(pan * Math.PI / 2);
      const ev = { type: 'col', stream: k, col: c, scr, out, manual, age: out ? null : src ? now - stamp : 0, a: st.at.slice() };
      if (dense) ev.x = fx;
      if (p.ml) { this.readResid(st, out ? null : scr); ev.m = st.rat.slice(); ev.only = !!p.ml.only; }
      this.emit(ev);
    }
    this.s = 0;
  }
  /* ---------- All at once (p.mode 'chord') ----------
     Non-scanning sound, as in the PSVA (Capelle et al., 1998) and The Vibe (Hanneton,
     Auvray and Durette, 2010).
     No sweep: every column of the field sounds together, all the time. Each row is one
     tone (rows as pitch, as in the sweeps), and each column adds to that row's tone in the
     left and right ears by its brightness and its place across the picture (equal-power
     panning), so a row's tone sits where its bright columns are. Columns at the same pitch
     add up to one tone, so the work per sample is the same as one column of a sweep.
     The weights are refreshed from the newest picture every block of CHORD_MS and glide
     there across the block. p.cband (optional) pools the field into that many bands, each
     the brightest of its columns, for fewer, clearer positions. Loudness: the weights are
     divided by √(bands) (sources add in power) and then held so that neither ear's
     RMS exceeds CHORD_RMS, so a bright, busy picture is no louder than a soft wash and the
     final tanh stays far from clipping. With p.split each half is its own bank of tones in
     its own ear, with the split options for ears, stereo and telling them apart. */
  applyChord(p) {
    this.colLen = this.rampLen = Math.max(16, Math.round(ScanSynth.CHORD_MS / 1000 * this.sr));
    const rows = p.rows, banks = p.split && this.ss ? this.ss : [this];
    for (const b of banks) if (!b.cl1 || b.cl1.length !== rows) {
      for (const k of ['cl0', 'cl1', 'cr0', 'cr1', 'ml0', 'ml1', 'mr0', 'mr1']) b[k] = new Float32Array(rows);
    }
    this.chordBlk = 0;
  }
  // The weights of one bank over the columns lo..hi of grid G (w × h): into outL and outR,
  // pooled into at most nb bands; returns the number of bands used.
  chordWeights(G, w, h, lo, hi, nb, k, split, outL, outR) {
    const p = this.p, rows = p.rows, cols = p.cols, K = hi - lo + 1, n = Math.max(1, Math.min(K, nb || K));
    outL.fill(0); outR.fill(0);
    if (!G || !w || !h) return n;
    for (let b = 0; b < n; b++) {
      const c0 = lo + Math.floor(b * K / n), c1 = lo + Math.floor((b + 1) * K / n) - 1, mid = (c0 + c1) / 2;
      const pan = split ? this.splitPan(k, mid, lo, hi) : cols > 1 ? mid / (cols - 1) : 0.5;
      const gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
      for (let r = 0; r < rows; r++) {
        const y = Math.min(h - 1, Math.floor(r * h / rows));
        let v = 0;
        for (let c = c0; c <= c1; c++) { const x = Math.min(w - 1, Math.floor(c * w / cols)), a = G[y * w + x]; if (a > v) v = a; }
        outL[r] += v * gl; outR[r] += v * gr;
      }
    }
    return n;
  }
  chordColumn(now) {
    if (this.pend) { this.apply(this.pend); this.pend = null; }
    const p = this.p, rows = p.rows, split = !!p.split && !!this.ss, banks = split ? this.ss : [this];
    const ranges = split ? ScanSynth.splitRanges(p) : [{ lo: p.w0, hi: p.w1 }];
    let eL = 0, eR = 0;
    banks.forEach((b, k) => {
      for (const [f, t] of [['cl0', 'cl1'], ['cr0', 'cr1'], ['ml0', 'ml1'], ['mr0', 'mr1']]) b[f].set(b[t]);
      const n = this.chordWeights(this.frame, this.fw, this.fh, ranges[k].lo, ranges[k].hi, p.cband, k, split, b.cl1, b.cr1);
      const g = this.norm / Math.sqrt(n);
      for (let r = 0; r < rows; r++) { b.cl1[r] *= g; b.cr1[r] *= g; eL += b.cl1[r] * b.cl1[r]; eR += b.cr1[r] * b.cr1[r]; }
      b.chordG = g; b.chordN = n;
    });
    // [WHY] Hold each ear's RMS (a sum of tones at random phases: √(Σ w² / 2)) at CHORD_RMS.
    const rms = Math.sqrt(Math.max(eL, eR) / 2), lim = rms > ScanSynth.CHORD_RMS ? ScanSynth.CHORD_RMS / rms : 1;
    banks.forEach((b, k) => {
      if (lim < 1) for (let r = 0; r < rows; r++) { b.cl1[r] *= lim; b.cr1[r] *= lim; }
      if (p.ml) {
        this.chordWeights(this.res, this.rw, this.rh, ranges[k].lo, ranges[k].hi, p.cband, k, split, b.ml1, b.mr1);
        const g = b.chordG * lim;
        for (let r = 0; r < rows; r++) { b.ml1[r] *= g; b.mr1[r] *= g; }
      }
    });
    this.s = 0; this.tickN = 0;
    // The picture goes out every CHORD_SHOW blocks, which is plenty for the rebuilt picture;
    // the picture age goes with every block, for the lag figure.
    const show = (this.chordBlk = (this.chordBlk || 0) + 1) % ScanSynth.CHORD_SHOW === 1;
    const ev = { type: 'chord', t: now, age: this.frame ? now - this.stamp : 0, cols: p.cols, rows, w0: p.w0, w1: p.w1, bands: banks.map(b => b.chordN), lim };
    if (show) {
      ev.img = this.chordImage(this.frame, this.fw, this.fh, ranges, p.cband);
      if (p.ml) { ev.m = this.chordImage(this.res, this.rw, this.rh, ranges, p.cband); ev.only = !!p.ml.only; }
    }
    this.emit(ev);
  }
  // The pooled picture the all-at-once mode plays, as cols × rows, for the rebuilt picture.
  chordImage(G, w, h, ranges, nb) {
    const p = this.p, rows = p.rows, cols = p.cols, out = new Float32Array(cols * rows);
    if (!G || !w || !h) return out;
    for (const R of ranges) {
      const K = R.hi - R.lo + 1, n = Math.max(1, Math.min(K, nb || K));
      for (let b = 0; b < n; b++) {
        const c0 = R.lo + Math.floor(b * K / n), c1 = R.lo + Math.floor((b + 1) * K / n) - 1;
        for (let r = 0; r < rows; r++) {
          const y = Math.min(h - 1, Math.floor(r * h / rows));
          let v = 0;
          for (let c = c0; c <= c1; c++) { const a = G[y * w + Math.min(w - 1, Math.floor(c * w / cols))]; if (a > v) v = a; }
          for (let c = c0; c <= c1; c++) out[r * cols + c] = v;
        }
      }
    }
    return out;
  }
  /* ---------- The extended sample path ----------
     Used only with the motion layer or the all-at-once mode (this.ext), so the original
     paths below stay as they were. The motion layer (p.ml) adds, over the main sound, the
     residual of each row (what changed beyond your own turning) on the same tones:
       style 'trem'   the residual cells pulse at ML_TREM_HZ, a rough flutter;
       style 'bright' a brighter tone: the third partial with some fundamental;
       style 'noise'  the tone times a rough noise, a hiss at that pitch;
     at level p.ml.lvl, and p.ml.only leaves out the main sound. */
  extSample(L, R, i) {
    const p = this.p, TL = this.TL, rows = p.rows, ml = p.ml, chord = p.mode === 'chord';
    const k = this.s < this.rampLen ? this.s / this.rampLen : 1, main = ml && ml.only ? 0 : 1;
    let mod = 0, bright = false;
    if (ml) {
      if (ml.style === 'bright') { mod = 1; bright = true; }
      else if (ml.style === 'noise') {
        // A small integer generator of its own, so the layer never touches Math.random.
        this.nz = (Math.imul(this.nz | 0 || 22695477, 1664525) + 1013904223) | 0;
        this.nlp = (this.nlp || 0) + ((this.nz / 2147483648) - (this.nlp || 0)) * 0.35;
        mod = this.nlp * 3.5;
      } else {
        this.mph = ((this.mph || 0) + ScanSynth.ML_TREM_HZ / this.sr) % 1;
        mod = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.mph);
      }
      mod *= ml.lvl;
    }
    const banks = p.split && this.ss ? this.ss : [this];
    const g = chord ? 1 : p.split ? this.norm * Math.SQRT1_2 : this.norm;
    let l = 0, rr = 0;
    for (let n = 0; n < banks.length; n++) {
      const b = banks[n], tab = b.tab || this.tab, ph = b.ph, inc = b.inc;
      if (chord) {
        let sl = 0, sr = 0;
        const cl0 = b.cl0, cl1 = b.cl1, cr0 = b.cr0, cr1 = b.cr1;
        for (let r = 0; r < rows; r++) {
          let q = ph[r];
          const v = tab[q | 0], wl = cl0[r] + (cl1[r] - cl0[r]) * k, wr = cr0[r] + (cr1[r] - cr0[r]) * k;
          sl += v * wl * main; sr += v * wr * main;
          if (ml) {
            const xl = b.ml0[r] + (b.ml1[r] - b.ml0[r]) * k, xr = b.mr0[r] + (b.mr1[r] - b.mr0[r]) * k;
            if (xl > 1e-5 || xr > 1e-5) { const u = (bright ? 0.4 * v + 0.75 * tab[(q * 3 % TL) | 0] : v) * mod; sl += u * xl; sr += u * xr; }
          }
          q += inc[r]; if (q >= TL) q -= TL; ph[r] = q;
        }
        l += sl; rr += sr;
      } else {
        const af = b.af, at = b.at, raf = b.raf, rat = b.rat;
        let s = 0, m = 0;
        for (let r = 0; r < rows; r++) {
          const a = k < 1 ? af[r] + (at[r] - af[r]) * k : at[r]; let q = ph[r];
          const v = tab[q | 0];
          if (a > 1e-4) s += a * v;
          if (ml) { const x = k < 1 ? raf[r] + (rat[r] - raf[r]) * k : rat[r]; if (x > 1e-4) m += x * (bright ? 0.4 * v + 0.75 * tab[(q * 3 % TL) | 0] : v); }
          q += inc[r]; if (q >= TL) q -= TL; ph[r] = q;
        }
        s = (s * main + m * mod) * g;
        l += s * (b.glf + (b.glt - b.glf) * k); rr += s * (b.grf + (b.grt - b.grf) * k);
      }
    }
    if (this.tickN > 0) { const v = (Math.random() * 2 - 1) * 0.35 * (this.tickN / this.tick0); l += v; rr += v; this.tickN--; }
    L[i] = Math.tanh(l); R[i] = Math.tanh(rr);
  }
  // One output sample of the two streams. Each is scaled by 1/√2, so two streams together
  // carry the same power as one stream alone instead of twice as much.
  splitSample(L, R, i) {
    const TL = this.TL, rows = this.p.rows, k = this.s < this.rampLen ? this.s / this.rampLen : 1, g = this.norm * Math.SQRT1_2;
    let l = 0, rr = 0;
    for (let n = 0; n < 2; n++) {
      const st = this.ss[n], tab = st.tab, ph = st.ph, inc = st.inc, af = st.af, at = st.at;
      let s = 0;
      for (let r = 0; r < rows; r++) {
        const a = k < 1 ? af[r] + (at[r] - af[r]) * k : at[r]; let q = ph[r];
        if (a > 1e-4) s += a * tab[q | 0];
        q += inc[r]; if (q >= TL) q -= TL; ph[r] = q;
      }
      s *= g;
      l += s * (st.glf + (st.glt - st.glf) * k); rr += s * (st.grf + (st.grt - st.grf) * k);
    }
    if (this.tickN > 0) { const v = (Math.random() * 2 - 1) * 0.35 * (this.tickN / this.tick0); l += v; rr += v; this.tickN--; }
    L[i] = Math.tanh(l); R[i] = Math.tanh(rr);
  }
  process(L, R, n, now) {
    const sr = this.sr, tab = this.tab, TL = this.TL;
    for (let i = 0; i < n; i++) {
      if (this.s >= this.colLen) this.startColumn(now + i / sr);
      if (this.ext) { this.extSample(L, R, i); this.s++; continue; }
      if (this.p.split) { this.splitSample(L, R, i); this.s++; continue; }
      const rows = this.p.rows, ph = this.ph, inc = this.inc, af = this.af, at = this.at;
      const k = this.s < this.rampLen ? this.s / this.rampLen : 1;
      let s = 0;
      if (k < 1) {
        for (let r = 0; r < rows; r++) {
          const a = af[r] + (at[r] - af[r]) * k; let q = ph[r];
          if (a > 1e-4) s += a * tab[q | 0];
          q += inc[r]; if (q >= TL) q -= TL; ph[r] = q;
        }
      } else {
        for (let r = 0; r < rows; r++) {
          const a = at[r]; let q = ph[r];
          if (a > 1e-4) s += a * tab[q | 0];
          q += inc[r]; if (q >= TL) q -= TL; ph[r] = q;
        }
      }
      s *= this.norm;
      const gl = this.glf + (this.glt - this.glf) * k, gr = this.grf + (this.grt - this.grf) * k;
      let l = s * gl, rr = s * gr;
      if (this.tickN > 0) { const v = (Math.random() * 2 - 1) * 0.35 * (this.tickN / this.tick0); l += v; rr += v; this.tickN--; }
      L[i] = Math.tanh(l); R[i] = Math.tanh(rr);
      this.s++;
    }
  }
}
