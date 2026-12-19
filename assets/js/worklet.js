/* The AudioWorklet processor 'scan-synth': runs ScanSynth on the audio thread and passes the
   page's messages (parameters, pictures, restarts) to it and its events back. engine.js
   loads this file with audioWorklet.addModule. */

import { ScanSynth } from './synth.js';

class ScanProc extends AudioWorkletProcessor {
  constructor() {
    super();
    this.s = new ScanSynth(sampleRate);
    this.s.emit = ev => this.port.postMessage(ev);
    this.port.onmessage = e => {
      const m = e.data, s = this.s;
      if (m.type === 'params') s.setParams(m.p);
      else if (m.type === 'frame') s.setFrame(m.data, m.w, m.h, m.stamp, m.yaw);
      else if (m.type === 'pano') s.setPano(m.data, m.w, m.h, m.stamp);
      else if (m.type === 'resid') s.setResid(m.data, m.w, m.h);
      else if (m.type === 'restart') s.restart(m.dir);
      else if (m.type === 'dir') s.setDir(m.dir);
    };
  }
  process(inputs, outputs) { const o = outputs[0]; this.s.process(o[0], o[1] || o[0], o[0].length, currentTime); return true; }
}
registerProcessor('scan-synth', ScanProc);
