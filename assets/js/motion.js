/* Heading and turning: the heading and turn speed from drag, keys, buttons, auto-turn,
   the gyro and the picture estimate (Motion), the self-motion source in force (selfMotion), the turning state with hysteresis (TurnState), the driven heading of
   replays and study blocks (Drive), and the heading placed ahead by the audio delay. */

import { Engine } from './engine.js';
import { Profiles, Settings } from './profiles.js';
import { Recs } from './recordings.js';
import { Restart } from './scanner.js';
import { Source } from './source.js';
import { $, relAz, wrap360 } from './util.js';
import { Announce, note, setMsg } from './ui/announce.js';

// The heading (yaw, and unwrapped uyaw) and the turn speed, updated every frame.
export const Motion = {
  // omega: turn speed in °/s, the sum of exactOmega (drag, keys, buttons and auto-turn,
  // low-passed over 120 ms for the readout only), the gyro's own smoothed rate and the
  // picture estimate's smoothed rate (each only while it is the self-motion source).
  yaw: 0, uyaw: 0, omega: 0, exactOmega: 0, drag: 0, keys: { l: 0, r: 0 }, sweepPh: 0,
  // Degrees still to turn from a button or Page Up/Down, spent at STEP_RATE so the
  // turn speed stays realistic instead of jumping 30° in one frame.
  pending: 0, STEP_RATE: 120,
  // autoOff: a study block suspends the auto-turn setting, so only the block's own
  // motion condition moves the view.
  autoOff: false,
  // Gyro: rate is the newest raw reading (°/s, chosen axis); avg is a 0.25 s average of it (settled within a second),
  // which "Zero gyro drift" captures as bias; smooth is the filtered rate after bias,
  // gain and inversion; used is the unsmoothed rate while smooth is outside the dead zone,
  // which is what moves the heading.
  // rateOut: smooth after the dead zone, the gyro's share of the turn speed.
  gyro: { on: false, rate: 0, got: false, avg: 0, bias: 0, smooth: 0, used: 0, rateOut: 0 }, handler: null,
  // useGyro: the gyro moves the heading (false while the picture estimate or none is chosen
  // for a camera, video or screen). picture: the picture estimate's share, see pictureStep.
  useGyro: true,
  picture: { on: false, deg: 0, since: 0, smooth: 0, rateOut: 0 },
  update(dt) {
    let d = this.drag; this.drag = 0;
    d += (this.keys.r - this.keys.l) * 90 * dt;
    if (this.pending) {
      const step = Math.sign(this.pending) * Math.min(Math.abs(this.pending), this.STEP_RATE * dt);
      d += step; this.pending -= step;
      if (Math.abs(this.pending) < 1e-6) this.pending = 0;
    }
    const mode = this.autoOff ? 'off' : $('autoMode').value, sp = Settings.num('autoSpeed');
    if (mode === 'const') d += sp * dt;
    else if (mode === 'sweep') {
      const A = Settings.num('sweepAmp'), f = Math.abs(sp) / (2 * Math.PI * A), prev = A * Math.sin(this.sweepPh);
      this.sweepPh += 2 * Math.PI * f * dt;
      d += A * Math.sin(this.sweepPh) - prev;
    }
    const w = dt > 0 ? d / dt : 0;
    this.exactOmega += (w - this.exactOmega) * (1 - Math.exp(-dt / 0.12));
    // The gyro alone is filtered: drift and hand tremor are real sensor noise, whereas
    // drag, keys and auto-turn are exact and move the heading untouched.
    const gy = this.gyro;
    if (gy.on && this.useGyro) {
      const r = (gy.rate - gy.bias) * Settings.num('gyroGain') * (Settings.on('gyroInv') ? -1 : 1);
      const tau = Settings.num('gyroSmooth') / 1000;
      gy.smooth += (r - gy.smooth) * (tau > 0 ? 1 - Math.exp(-dt / tau) : 1);
      // The smoothed rate only decides whether you are turning (and feeds the turn speed);
      // the heading follows the unsmoothed rate. Integrating the smoothed rate made the
      // heading trail the phone by the smoothing time (120 ms by default), which put
      // world-anchored directions several degrees off while turning.
      const turning = Math.abs(gy.smooth) >= Settings.num('gyroDead');
      gy.used = turning ? r : 0; gy.rateOut = turning ? gy.smooth : 0;
      d += gy.used * dt;
    } else gy.smooth = gy.used = gy.rateOut = 0;
    this.uyaw += d; this.yaw = ((this.uyaw % 360) + 360) % 360;
    this.omega = this.exactOmega + gy.rateOut + this.picture.rateOut;
  },
  /* The picture estimate as self-motion: deg is the apparent turn since the last new frame
     (the picture sliding left by a tenth of its width is a right turn of a tenth of the
     screen width in degrees), or null when no new frame arrived. The heading moves by deg at
     once, unless a replay or a study block drives it; the turn speed is deg over the time
     since the previous new frame, smoothed over PIC_TAU s, and falls back to 0 when no new
     frame has come for PIC_IDLE s (a still screen sends none). on false clears it. */
  PIC_TAU: 0.15, PIC_IDLE: 0.25,
  pictureStep(deg, dt, on) {
    const pic = this.picture;
    if (!on) { pic.on = false; pic.deg = 0; pic.since = 0; pic.smooth = 0; pic.rateOut = 0; return; }
    pic.on = true; pic.since += dt;
    if (deg != null) {
      const span = Math.max(pic.since, 1 / 240), r = deg / span;
      pic.smooth += (r - pic.smooth) * (1 - Math.exp(-span / this.PIC_TAU));
      pic.since = 0; pic.deg = deg;
      if (!Drive.kind) { this.uyaw += deg; this.yaw = ((this.uyaw % 360) + 360) % 360; }
    } else if (pic.since > this.PIC_IDLE) pic.smooth += (0 - pic.smooth) * (1 - Math.exp(-dt / this.PIC_TAU));
    pic.rateOut = pic.smooth;
    if (!Drive.kind) this.omega = this.exactOmega + this.gyro.rateOut + pic.rateOut;
  },
  // Take the gyro's recent average, while the phone is held still, as its drift.
  zeroDrift() {
    if (!this.gyro.on || !this.gyro.got) { note('turnMsg', 'Turn on the phone gyro first, then hold the phone still and zero the drift.', 'gyro'); return; }
    this.gyro.bias = this.gyro.avg; this.gyro.smooth = 0;
    Profiles.setExtra('gyroBias', this.gyro.bias);
    const b = Math.round(this.gyro.bias * 10) / 10 || 0;
    note('turnMsg', `Gyro drift zeroed: ${b} degrees per second taken off every reading.`, 'gyro');
  },
  turnBy(deg) { this.pending += deg; },
  reset() { this.uyaw = 0; this.yaw = 0; this.sweepPh = 0; this.pending = 0; },
  async toggleGyro(btn) {
    if (this.gyro.on) {
      // Stop listening as well, so the sensor is not read while the gyro is off.
      this.gyro.on = false; this.gyro.rate = 0; this.gyro.got = false;
      if (this.handler) { removeEventListener('devicemotion', this.handler); this.listening = false; }
      btn.textContent = 'Use phone gyro'; note('turnMsg', 'Gyro off.', 'gyro'); return;
    }
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== 'granted') throw new Error('denied');
      }
      if (!this.handler) {
        this.handler = e => {
          const rr = e.rotationRate; if (!rr) return;
          const v = rr[$('gyroAxis').value];
          if (v == null) return;
          const g = this.gyro, now = performance.now(), dt = g.at ? Math.min(0.2, (now - g.at) / 1000) : 0;
          g.at = now; g.rate = v;
          g.avg = g.got ? g.avg + (v - g.avg) * (1 - Math.exp(-dt / 0.25)) : v;
          g.got = true;
        };
      }
      if (!this.listening) { addEventListener('devicemotion', this.handler); this.listening = true; }
      this.gyro.on = true; btn.textContent = 'Stop gyro';
      setMsg('turnMsg', 'Waiting for motion data…');
      setTimeout(() => this.gyro.on && note('turnMsg', this.gyro.got
        ? 'Gyro on. Turn your body with the phone; tick Invert gyro if the room turns the wrong way.'
        : 'No motion data arrived. Motion sensors need a secure page (https or localhost) on a phone, and are blocked inside some embedded viewers.', 'gyro'), 1500);
    } catch (e) { note('turnMsg', 'Motion permission was refused.', 'gyro'); }
  }
};

/* ============ Turning state, with hysteresis ============ */
/* still, left or right. Turning starts when the speed rises above "start above" and
   stops only when it falls below the lower "stop below", so a speed hovering near one
   threshold cannot flicker the state. A swing straight past the opposite start
   threshold is a reversal. The state drives the restart-on-turn option. */
export const TURN_WORDS = { still: 'still', left: 'turning left', right: 'turning right' };
// The turning state: still, left or right, with its spoken changes.
export const TurnState = {
  state: 'still', said: 'still', saidAt: -1e9, timer: 0, SETTLE: 400, GAP: 2000,
  update(now) {
    const w = Motion.omega, on = Settings.num('turnOn'), off = Math.min(Settings.num('turnOff'), on - 1);
    let st = this.state;
    if (st === 'still') { if (w > on) st = 'right'; else if (w < -on) st = 'left'; }
    else if (st === 'right') { if (w < -on) st = 'left'; else if (w < off) st = 'still'; }
    else { if (w > on) st = 'right'; else if (w > -off) st = 'still'; }
    if (st === this.state) return;
    this.state = st;
    if (st !== 'still') Restart.onTurn(st, now);
    this.queueSay();
  },
  /* Spoken only on a change, after it has held for SETTLE ms, and at most once per GAP ms,
     so a quick wobble says nothing and a busy auto-turn does not chatter. */
  queueSay() {
    if (this.timer || !Settings.on('turnAnnounce')) return;
    const wait = Math.max(this.SETTLE, this.saidAt + this.GAP - performance.now());
    this.timer = setTimeout(() => {
      this.timer = 0;
      if (!Settings.on('turnAnnounce') || this.state === this.said) return;
      this.said = this.state; this.saidAt = performance.now();
      const t = TURN_WORDS[this.state];
      Announce.say(t[0].toUpperCase() + t.slice(1) + '.', 'turnstate');
    }, wait);
  },
  text() { return { still: 'Still', left: 'Turning left (←)', right: 'Turning right (→)' }[this.state]; }
};

/* The self-motion source in force: 'room' for the virtual room (its heading is exact), else
   the "Self-motion for camera, video and screen" choice: 'gyro' (the gyro and the turn
   controls, as always), 'picture' (estimated from the picture) or 'none'. */
export const SELF_MOTION_NAMES = { room: 'the room\'s own heading', gyro: 'gyro and turn controls', picture: 'estimate from the picture', none: 'none' };
export function selfMotion() { return Source.kind === 'scene' ? 'room' : ($('selfMotion').value || 'gyro'); }

// The unwrapped heading nearest to the current one that faces az, so a jump never spins
// the world-anchored sweep round a whole turn.
export const unwrapTo = az => Motion.uyaw + relAz(az, Motion.yaw);

/* ============ Driven heading: held still, constant turn or a replay ============ */
/* While a drive runs it sets the heading every frame and your own turning (gyro, drag,
   keys, buttons) is ignored: that is what makes a replay passive. Time is the page clock,
   the same one recordings use, so a replay follows the recorded path in real time. The
   turn speed it reports is smoothed over 120 ms like the other exact turn sources, so the
   turning state, narrowing and restarts behave as they do under auto-turn. */
export const Drive = {
  kind: null, t0: 0, base: 0, rec: null, speed: 0, loop: false, prevU: 0, om: 0, onEnd: null,
  begin(kind, base, extra) {
    Object.assign(this, { kind, t0: performance.now(), base, prevU: base, om: 0, rec: null, speed: 0, loop: false, onEnd: null }, extra);
    // Take the starting heading at once, not at the next frame, so a recording or a trial
    // that begins right now starts from the driven heading.
    Motion.uyaw = base; Motion.yaw = wrap360(base); Motion.pending = 0; Motion.drag = 0;
  },
  still(base) { this.begin('still', base); },
  constant(base, speed) { this.begin('const', base, { speed }); },
  replay(rec, base, loop, onEnd) { this.begin('replay', base, { rec, loop: !!loop, onEnd: onEnd || null }); },
  stop() { this.kind = null; this.rec = null; this.onEnd = null; },
  step(now, dt) {
    if (!this.kind) return;
    const t = Math.max(0, (now - this.t0) / 1000);
    let u = this.base, ended = false;
    if (this.kind === 'const') u += this.speed * t;
    else if (this.kind === 'replay') { u += Recs.at(this.rec, t, this.loop); ended = !this.loop && t * 1000 >= this.rec.dur; }
    const w = dt > 0 ? (u - this.prevU) / dt : 0; this.prevU = u;
    if (dt > 0) this.om += (w - this.om) * (1 - Math.exp(-dt / 0.12));
    Motion.uyaw = u; Motion.yaw = wrap360(u); Motion.drag = 0; Motion.pending = 0;
    Motion.exactOmega = this.om; Motion.omega = this.om;
    if (ended) { const cb = this.onEnd; this.stop(); if (cb) cb(); }
  }
};
// The heading sent with each picture: now, or with "place ahead by the audio delay" ticked,
// where the turn will have taken it when this sound reaches the ears.
export function anchorYaw() { return Motion.uyaw + (Settings.on('anchorLead') ? Motion.omega * Engine.outLatency() / 1000 : 0); }
