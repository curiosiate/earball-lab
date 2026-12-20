/* The image source: the virtual room, the camera, a video file or a shared screen or
   window, drawn into the view, with the optional crop region of the non-room sources. */

import { Engine } from './engine.js';
import { ballShown, Scene } from './scene.js';
import { Settings } from './profiles.js';
import { $, VH, VW } from './util.js';
import { Announce, note } from './ui/announce.js';

// The image sources in words.
export const SOURCE_NAMES = { scene: 'virtual room', camera: 'camera', video: 'video file', screen: 'screen or window' };

/* Why screen sharing cannot be offered here, in words, or '' when it can. Phone and tablet
   browsers do not let a page capture the screen; nor does a page that is not secure. */
export function screenUnsupported(nav = navigator, secure = globalThis.isSecureContext) {
  const ua = nav.userAgent || '', mobile = nav.userAgentData && typeof nav.userAgentData.mobile === 'boolean'
    ? nav.userAgentData.mobile : /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (mobile) return 'Screen sharing is not available on phones and tablets: their browsers do not let a page capture the screen. Use a desktop browser such as Chrome, Edge or Firefox, or record your screen and load the recording as a video file.';
  if (secure === false) return 'Screen sharing needs a secure page (https or localhost).';
  if (!nav.mediaDevices || typeof nav.mediaDevices.getDisplayMedia !== 'function') return 'This browser does not let a page share a screen or window. Recent desktop Chrome, Edge, Firefox and Safari do.';
  return '';
}

/* The crop region in percent of the captured frame, kept inside the frame: x and y from
   the left and top edge, w and h the size, at least 5 percent each. on: the crop is in use.
   The controls may hold any value in their ranges; this is what is applied. */
export function cropRect(get = id => Settings.num(id), on = Settings.on('cropOn')) {
  const n = (id, d) => { const v = get(id); return Number.isFinite(v) ? v : d; };
  const x = Math.min(95, Math.max(0, n('cropX', 0))), y = Math.min(95, Math.max(0, n('cropY', 0)));
  const w = Math.min(100 - x, Math.max(5, n('cropW', 100))), h = Math.min(100 - y, Math.max(5, n('cropH', 100)));
  return { on, x, y, w, h };
}
// The crop as logged: "x;y;w;h" in percent, or '' when it is off or the source is the room.
export function cropLog(kind = Source.kind) {
  const c = cropRect();
  return !c.on || kind === 'scene' ? '' : [c.x, c.y, c.w, c.h].map(v => Math.round(v * 10) / 10).join(';');
}
// The crop region in words.
export function cropWords(c = cropRect()) {
  if (!c.on) return 'Crop off: the whole picture, filling the view as before.';
  const r = v => Math.round(v * 10) / 10;
  if (c.x === 0 && c.y === 0 && c.w === 100 && c.h === 100) return 'Crop on, whole frame: all of the captured picture, stretched to fill the view.';
  return `Crop on: from ${r(c.x)} to ${r(c.x + c.w)} percent across and ${r(c.y)} to ${r(c.y + c.h)} percent down, ${r(c.w)} by ${r(c.h)} percent of the frame, stretched to fill the view.`;
}
// The source in use, the video element it plays through, and drawing it into the view.
export const Source = {
  // vfCount: how many new video frames have arrived (each requestVideoFrameCallback), and
  // vfAt the page time of the newest, so the picture estimate runs only on a frame that is
  // new. label: the shared surface's name.
  kind: 'scene', vid: $('vid'), stream: null, msg: '', vfStamp: 0, vfCount: 0, vfAt: -1e9, rvfc: false, url: '', label: '',
  async set(kind) {
    this.kind = kind; this.msg = '';
    if (kind !== 'camera') this.stopCam();
    if (kind === 'screen') {
      // [WHY] Browsers allow screen capture only from a user action, so choosing this source
      // does not start it; the "Choose a screen or window" button does.
      const why = screenUnsupported();
      this.msg = why ? 'Screen sharing unavailable here' : 'Press Choose a screen or window';
      note('srcMsg', why || 'Screen or window source. Press Choose a screen or window, then pick one in the browser\'s own sharing dialog.', 'source');
      return;
    }
    if (kind === 'camera') {
      // A screen share in progress stops before the camera starts.
      this.stopCam();
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('none');
        this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        this.vid.removeAttribute('src'); this.vid.srcObject = this.stream; await this.vid.play();
        note('srcMsg', 'Camera on. Hold the phone at eye level; the view is cropped to 4:3.', 'source');
      } catch (e) {
        this.msg = 'Camera unavailable here';
        note('srcMsg', 'Camera unavailable. It needs a secure page (https or localhost) and your permission, and it is blocked inside some embedded viewers. The virtual room and video files still work.', 'source');
      }
    } else if (kind === 'video' && !this.vid.src) {
      this.msg = 'Choose a video file';
      note('srcMsg', 'Video file source. Choose a video file to scan.', 'source');
      $('videoFile').click();
    } else {
      Announce.say(`Source: ${SOURCE_NAMES[kind]}.`, 'source');
    }
  },
  stopCam() {
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; this.vid.srcObject = null; this.label = ''; }
  },
  /* Share a screen, window or tab: called only from the button, as browsers require. The
     audio of what is shared is never asked for. Refusal, cancelling and an unsupported
     browser are each said in words; stopping the share from the browser's own controls
     falls back to the virtual room. */
  async startScreen() {
    const why = screenUnsupported();
    if (why) { note('srcMsg', why, 'source'); return false; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    } catch (e) {
      const name = e && e.name, sys = /system/i.test(String(e && e.message));
      note('srcMsg', name === 'NotAllowedError'
        ? (sys ? 'Screen sharing was blocked by the operating system. On a Mac, allow the browser under System Settings, Privacy and Security, Screen Recording, then try again.'
          : 'Screen sharing did not start: the sharing dialog was cancelled, or permission was refused. Press Choose a screen or window to try again.')
        : name === 'NotFoundError' ? 'No screen or window was available to share.'
        : name === 'NotReadableError' ? 'The screen could not be read: another program may be holding it, or the operating system refused. Try again, or choose another window.'
        : name === 'InvalidStateError' ? 'Screen sharing must be started by pressing the button.'
        : 'Screen sharing could not start in this browser.', 'source');
      return false;
    }
    // A share replaces whatever was playing: an earlier share or the camera stops now.
    this.stopCam();
    const track = stream.getVideoTracks()[0];
    this.stream = stream; this.kind = 'screen'; this.msg = ''; this.label = track && track.label ? track.label : '';
    if (track) track.addEventListener('ended', () => this.shareEnded(stream));
    this.vid.removeAttribute('src'); this.vid.srcObject = stream;
    try { await this.vid.play(); } catch (e) { /* a muted stream still plays; the view says if it does not */ }
    const src = $('srcScreen'); if (src) src.checked = true;
    note('srcMsg', `Sharing ${this.label ? '"' + this.label + '"' : 'your screen'}. The browser shows its own sharing indicator; stop from there or switch source here. Only the picture is used: the shared program's own sound still plays as usual, so you may want to turn it down.`, 'source');
    return true;
  },
  // Where screen sharing cannot work (a phone or tablet, an insecure page, an older
  // browser), its choice and button are hidden and the reason is shown in their place.
  initScreen() {
    const why = screenUnsupported();
    if (!why) return;
    for (const id of ['srcScreen', 'srcScreenL', 'screenBtn']) { const el = $(id); if (el) el.hidden = true; }
    const h = $('screenHint'); if (h) h.textContent = why;
  },
  // The share was stopped outside the lab (the browser's "Stop sharing", or the window closed).
  shareEnded(stream) {
    if (this.stream !== stream) return;
    this.stopCam(); this.kind = 'scene'; this.msg = '';
    const r = $('srcScene'); if (r) r.checked = true;
    note('srcMsg', 'Screen sharing ended. Back to the virtual room.', 'source');
  },
  loadFile(f) {
    this.stopCam(); this.vid.srcObject = null;
    // Free the previous file's object URL; each one pins the whole video in memory.
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(f);
    this.vid.src = this.url; this.vid.loop = true; this.vid.play().catch(() => {});
    this.kind = 'video'; this.msg = ''; $('srcVideo').checked = true;
    note('srcMsg', 'Playing your video on a loop. Turning controls only change the coverage figures here, not the picture.', 'source');
  },
  watchFrames() {
    const v = this.vid;
    if (!('requestVideoFrameCallback' in v)) return;
    this.rvfc = true;
    const cb = () => { this.vfStamp = Engine.ctx ? Engine.ctx.currentTime : 0; this.vfCount++; this.vfAt = performance.now(); v.requestVideoFrameCallback(cb); };
    v.requestVideoFrameCallback(cb);
  },
  stamp() {
    const now = Engine.ctx.currentTime;
    return this.kind === 'scene' || !this.vfStamp ? now : Math.min(now, this.vfStamp);
  },
  render(g, yaw, t) {
    g.fillStyle = '#000'; g.fillRect(0, 0, VW, VH);
    if (this.kind === 'scene') { Scene.render(g, yaw, t, ballShown()); return true; }
    const v = this.vid;
    if (v.readyState < 2 || !v.videoWidth) {
      g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '14px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(this.msg || (this.kind === 'video' ? 'Choose a video file' : this.kind === 'screen' ? 'Press Choose a screen or window' : 'Waiting for camera…'), VW / 2, VH / 2);
      return false;
    }
    const c = cropRect();
    if (c.on) {
      // The chosen part of the frame, stretched to fill the view.
      const W = v.videoWidth, H = v.videoHeight;
      g.drawImage(v, c.x / 100 * W, c.y / 100 * H, c.w / 100 * W, c.h / 100 * H, 0, 0, VW, VH);
      return true;
    }
    const s = Math.max(VW / v.videoWidth, VH / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s;
    g.drawImage(v, (VW - w) / 2, (VH - h) / 2, w, h);
    return true;
  }
};
