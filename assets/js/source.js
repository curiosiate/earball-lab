/* The image source: the virtual room, the camera or a video file, drawn into the view. */

import { Engine } from './engine.js';
import { ballShown, Scene } from './scene.js';
import { $, VH, VW } from './util.js';
import { Announce, note } from './ui/announce.js';

// The image sources in words.
export const SOURCE_NAMES = { scene: 'virtual room', camera: 'camera', video: 'video file' };
// The source in use, the video element it plays through, and drawing it into the view.
export const Source = {
  kind: 'scene', vid: $('vid'), stream: null, msg: '', vfStamp: 0, url: '',
  async set(kind) {
    this.kind = kind; this.msg = '';
    if (kind !== 'camera') this.stopCam();
    if (kind === 'camera') {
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
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; this.vid.srcObject = null; }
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
    const cb = () => { this.vfStamp = Engine.ctx ? Engine.ctx.currentTime : 0; v.requestVideoFrameCallback(cb); };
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
      g.fillText(this.msg || (this.kind === 'video' ? 'Choose a video file' : 'Waiting for camera…'), VW / 2, VH / 2);
      return false;
    }
    const s = Math.max(VW / v.videoWidth, VH / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s;
    g.drawImage(v, (VW - w) / 2, (VH - h) / 2, w, h);
    return true;
  }
};
