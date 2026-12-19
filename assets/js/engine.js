/* The audio engine: the AudioWorklet node running worklet.js, or the ScriptProcessor
   fallback running the same ScanSynth on the page; the gain and gentle sound's soft
   limiter; the volume in use (gentle sound's ceiling, a hidden tab, a muted study trial
   or a listening check); and the sound check. */

import { Heard } from './heard.js';
import { Settings } from './profiles.js';
import { Restart, Scanner } from './scanner.js';
import { Stats } from './stats.js';
import { ScanSynth } from './synth.js';
import { Checks } from './study/checks.js';
import { Study } from './study/tasks.js';
import { Announce } from './ui/announce.js';

// The audio context and the node that plays the scan; every message to the synth goes through here.
export const Engine = {
  ctx: null, node: null, synth: null, gain: null, kind: 'Off', running: false,
  async start() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.gain = this.ctx.createGain();
      // Gentle sound's soft limiter: in the chain only while Gentle sound is on (route).
      this.limiter = this.ctx.createDynamicsCompressor();
      const lim = this.limiter, set = (k, v) => { try { lim[k].value = v; } catch (e) {} };
      set('threshold', -20); set('knee', 12); set('ratio', 12); set('attack', 0.003); set('release', 0.25);
      this.limiter.connect(this.ctx.destination);
      this.route();
      try {
        if (!this.ctx.audioWorklet) throw new Error('no worklet');
        // The processor is a module file beside this one; it imports the same ScanSynth.
        // [WHY] Resolved from this module's own URL, so it loads from any folder, a project
        // site's subpath included.
        await this.ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
        this.node = new AudioWorkletNode(this.ctx, 'scan-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        this.node.port.onmessage = e => this.onEvent(e.data);
        this.kind = 'AudioWorklet';
      } catch (e) {
        const s = this.synth = new ScanSynth(this.ctx.sampleRate);
        s.emit = ev => this.onEvent(ev);
        this.node = this.ctx.createScriptProcessor(1024, 1, 2);
        this.node.onaudioprocess = ev => { const o = ev.outputBuffer; s.process(o.getChannelData(0), o.getChannelData(1), o.length, ev.playbackTime || this.ctx.currentTime); };
        this.kind = 'ScriptProcessor';
      }
      this.node.connect(this.gain);
      Scanner.last = ''; Restart.syncDir();
    }
    await this.ctx.resume();
    this.running = true; setVol();
  },
  async stop() { if (this.ctx) await this.ctx.suspend(); this.running = false; },
  // Gentle sound off: gain straight to the speakers, as before. On: through the soft limiter.
  routedGentle: null,
  route() {
    if (!this.gain) return;
    const g = gentleOn();
    if (g === this.routedGentle) return;
    this.routedGentle = g;
    try { this.gain.disconnect(); } catch (e) {}
    this.gain.connect(g ? this.limiter : this.ctx.destination);
  },
  outLatency() { return this.ctx ? ((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000 : 0; },
  setParams(p) {
    if (!this.node) return;
    if (this.synth) this.synth.setParams(p); else this.node.port.postMessage({ type: 'params', p });
  },
  setFrame(data, w, h, stamp, yaw) {
    if (!this.node) return;
    if (this.synth) this.synth.setFrame(data, w, h, stamp, yaw);
    else this.node.port.postMessage({ type: 'frame', data, w, h, stamp, yaw }, [data.buffer]);
  },
  setPano(data, w, h, stamp) {
    if (!this.node) return;
    if (this.synth) this.synth.setPano(data, w, h, stamp);
    else this.node.port.postMessage({ type: 'pano', data, w, h, stamp }, [data.buffer]);
  },
  setResid(data, w, h) {
    if (!this.node) return;
    if (this.synth) this.synth.setResid(data, w, h);
    else this.node.port.postMessage({ type: 'resid', data, w, h }, [data.buffer]);
  },
  // dir: +1 sweeps left to right, -1 right to left.
  restart(dir) { this.send('restart', dir); },
  setDir(dir) { this.send('dir', dir); },
  send(type, dir) {
    if (!this.node) return;
    if (this.synth) { if (type === 'restart') this.synth.restart(dir); else this.synth.setDir(dir); }
    else this.node.port.postMessage({ type, dir });
  },
  onEvent(ev) {
    // A study trial waiting for its sound's onset takes it from this event's audio clock time.
    if (Study.awaitOnset) Study.markOnset(ev);
    // All at once: one event per block, with the pooled picture now and then.
    if (ev.type === 'chord') {
      if (ev.img) Heard.chord(ev);
      Stats.onManual(ev); Stats.chord = ev;
      return;
    }
    // Split-ear streams: every event names its stream, 0 the left half and 1 the right.
    if (ev.stream != null) {
      if (ev.type === 'scan') {
        if (Heard.cols !== ev.cols || Heard.rows !== ev.rows) Heard.reset(ev.cols, ev.rows);
        Heard.scanSplit(ev); Stats.streams[ev.stream].onScan(ev);
        if (ev.stream === 0) Study.onScan(); // imagery counts the sweeps of one stream
      } else if (ev.manual) { Heard.manualSplit(ev.stream, ev.col, ev.a, ev); Stats.onManual(ev); }
      else { Heard.colSplit(ev.stream, ev.col, ev.a, ev.scr, ev); Stats.streams[ev.stream].onCol(ev); }
      return;
    }
    if (ev.type === 'scan') {
      if (Heard.cols !== ev.cols || Heard.rows !== ev.rows) Heard.reset(ev.cols, ev.rows);
      Heard.scan(ev.w0, ev.w1, ev.mode === 'anchor'); Stats.onScan(ev); Study.onScan();
    } else if (ev.type === 'col' && ev.manual) { Heard.manual(ev.col, ev.a, ev); Stats.onManual(ev); }
    else if (ev.type === 'col') { Heard.col(ev.col, ev.a, ev.scr, ev); Stats.onCol(ev); }
  }
};
/* ============ Volume ============ */
/* Gentle sound: a lower loudness ceiling, a soft limiter, a slower scan and no click. */
export const GENTLE_CEIL = 40, GENTLE_SCAN = 1.5;
// Gentle sound is ticked.
export function gentleOn() { return Settings.on('gentle'); }
// The volume actually used, 0 to 100: the slider, held at the ceiling while Gentle sound is on.
export function volUsed() { const v = Settings.num('vol'); return gentleOn() ? Math.min(v, GENTLE_CEIL) : v; }

// hiddenMute: the tab is hidden and "Mute when this tab is hidden" is ticked.
let hiddenMute = false;
// The imagery task also mutes the sound (Study.muted) while you point from memory.
// The scan is silent while hidden, while a study trial mutes it, and while a listening check plays its own tones.
export function setVol() { if (Engine.gain) Engine.gain.gain.setTargetAtTime(hiddenMute || Study.muted || Checks.busy ? 0 : volUsed() / 100, Engine.ctx.currentTime, 0.02); }
// "Mute when this tab is hidden": follow the tab's visibility from now on.
export function watchVisibility() {
  document.addEventListener('visibilitychange', () => { hiddenMute = document.hidden && Settings.on('muteHidden'); setVol(); });
}
/* ============ Sound check ============ */
/* A short tone in the left ear, then the right. It uses the running engine's audio
   context when there is one; otherwise a throwaway context, so the scan never starts. */
let soundCheckBusy = false;
// T, or Sound check: the two tones, then what was played, in words.
export async function soundCheck() {
  // One check at a time: pressing T again while tones play would stack contexts and messages.
  if (soundCheckBusy) return;
  soundCheckBusy = true; setTimeout(() => { soundCheckBusy = false; }, 1100);
  const vol = volUsed() / 100;
  let ctx = Engine.running ? Engine.ctx : null;
  const own = !ctx;
  try {
    if (own) { const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); }
    await ctx.resume();
    const t0 = ctx.currentTime + 0.05;
    [[-1, 660, 0], [1, 880, 0.5]].forEach(([pan, f, at]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f;
      const start = t0 + at, end = start + 0.35;
      g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(0.3 * vol, start + 0.02);
      g.gain.setValueAtTime(0.3 * vol, end - 0.04); g.gain.linearRampToValueAtTime(0, end);
      let last = g;
      if (ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = pan; g.connect(pn); last = pn; }
      o.connect(g); last.connect(ctx.destination); o.start(start); o.stop(end + 0.05);
    });
    setTimeout(() => {
      if (own) ctx.close().catch(() => {});
      Announce.say(vol < 0.05
        ? `Sound check played, but the volume is at ${Math.round(vol * 100)} percent. Raise it and try again.`
        : 'Sound check played: a tone in the left ear, then the right. If you heard nothing, check the volume, and on iPhone the silent switch.', 'soundcheck', true);
    }, 1050);
  } catch (e) { Announce.say('Sound check failed: audio could not start in this browser.', 'soundcheck', true); }
}
