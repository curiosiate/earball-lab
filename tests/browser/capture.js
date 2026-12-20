/* The screen-capture browser test: the "Screen or window" source, the crop, the picture
   estimate of self-motion and the motion layer, end to end in headless Chrome or Chromium.

   getDisplayMedia is replaced before the page loads by a canvas.captureStream() of a known
   picture: a blurred random texture scrolling left at a fixed speed (what a game shows while
   its view turns right), a static blue band at the top and bottom (a HUD), and a white dot
   that moves up and down on its own (something moving in the world). The test checks that the
   source starts, that the centre crop applies (the bands leave the view), that the estimated
   turn rate matches the scroll within 10%, that the motion layer keeps the dot's residual
   while cancelling the scroll, and that stopping the shared track falls back to the room.

   Run: node tests/browser/capture.js. Chrome is found on PATH or through CHROME_PATH; without
   it the test is skipped. No network is used. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { findChrome, launch } from './cdp.js';
import { serve } from './server.js';
import { ROOT } from '../helpers/fake-dom.js';

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome or Chromium found on PATH; set CHROME_PATH to run it';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The shared picture: W × H pixels, scrolling SPEED pixels per second, the dot at DOT_X of
// the width. A 640 × 480 frame cropped to its centre half is 320 × 240, the view's own size.
const W = 640, H = 480, SPEED = 120, DOT_X = 0.6, BAND = 0.15;
// Runs in the page before its own scripts: the stand-in for the browser's screen picker.
const STUB = `(() => {
  const W = ${W}, H = ${H}, SPEED = ${SPEED}, BAND = ${BAND}, TW = 2048;
  const cap = window.__capture = { calls: 0, constraints: null, track: null, frames: 0 };
  // A texture with no repeat inside the search range: random grey rectangles on a mid grey,
  // blurred so a shift between columns reads cleanly. Seeded, so every run sees the same.
  function texture() {
    let s = 12345;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    const a = document.createElement('canvas'); a.width = TW; a.height = H;
    const g = a.getContext('2d');
    g.fillStyle = '#777'; g.fillRect(0, 0, TW, H);
    for (let i = 0; i < 700; i++) {
      const v = Math.floor(rnd() * 256);
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(rnd() * TW, rnd() * H, 8 + rnd() * 60, 8 + rnd() * 60);
    }
    const b = document.createElement('canvas'); b.width = TW; b.height = H;
    const gb = b.getContext('2d'); gb.filter = 'blur(2px)'; gb.drawImage(a, 0, 0);
    return b;
  }
  navigator.mediaDevices.getDisplayMedia = async constraints => {
    cap.calls++; cap.constraints = constraints;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), tex = texture(), t0 = performance.now();
    const draw = () => {
      const t = (performance.now() - t0) / 1000, off = (SPEED * t) % TW;
      g.drawImage(tex, -off, 0); g.drawImage(tex, TW - off, 0);
      g.fillStyle = '#0000ff'; g.fillRect(0, 0, W, H * BAND); g.fillRect(0, H * (1 - BAND), W, H * BAND);
      g.fillStyle = '#fff'; g.beginPath();
      g.arc(W * ${DOT_X}, H * (0.5 + 0.17 * Math.sin(2 * Math.PI * 0.8 * t)), 14, 0, 2 * Math.PI); g.fill();
      cap.frames++;
      if (!cap.stopped) requestAnimationFrame(draw);
    };
    draw();
    const stream = c.captureStream(30);
    cap.track = stream.getVideoTracks()[0];
    return stream;
  };
})();`;

// How many pixels of the view's row y are the HUD band's pure blue.
const BLUE_IN_ROW = y => `(() => { const d = document.getElementById('view').getContext('2d').getImageData(0, ${y}, 320, 1).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 200 && d[i] < 60 && d[i + 1] < 60) n++; return n; })()`;
// The motion layer's held residual: its total, and the share within 4 columns of the dot.
const RESIDUAL = dotCol => `(() => { const M = earballLabTest.MotionLayer, g = M.hold; if (!g) return null;
  let all = 0, near = 0; for (let r = 0; r < M.h; r++) for (let c = 0; c < M.w; c++) { const v = g[r * M.w + c]; all += v; if (Math.abs(c - ${dotCol}) <= 4) near += v; }
  return { all, near, cols: M.w }; })()`;
const setSelect = (id, value) => `(() => { const el = document.getElementById('${id}'); el.value = '${value}'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`;

test('screen capture: source, crop, picture estimate, motion layer and fallback', { skip, timeout: 120000 }, async t => {
  const server = await serve(ROOT.replace(/[\\/]$/, ''));
  const browser = await launch(chrome);
  try {
    const page = await browser.newPage();
    await page.offline(server.origin);
    await page.beforeLoad(STUB);
    await page.goto(`${server.origin}/index.html?selftest`);
    assert.ok(await page.waitFor('window.earballLabTest && document.documentElement.dataset.labReady === "true"', 5000), 'the lab started');

    await t.test('the screen source starts from its button', async () => {
      assert.equal(await page.eval("earballLabTest.screenUnsupported()"), '', 'a desktop page on localhost may share');
      assert.equal(await page.eval("document.getElementById('screenBtn').hidden"), false);
      await page.eval("document.getElementById('srcScreen').click()", { gesture: true });
      await page.eval("document.getElementById('screenBtn').click()", { gesture: true });
      assert.ok(await page.waitFor(`earballLabTest.Source.kind === 'screen' && document.getElementById('vid').videoWidth === ${W}`, 5000), 'the shared picture plays');
      assert.deepEqual(await page.eval('window.__capture.constraints'), { video: true, audio: false }, 'only the picture is asked for');
      assert.match(await page.eval("document.getElementById('srcMsg').textContent"), /^Sharing .*turn it down/);
      await sleep(300);
      assert.ok(await page.eval(BLUE_IN_ROW(4)) > 250, 'with the crop off, the top band is in view');
    });

    await t.test('the centre crop applies', async () => {
      await page.eval("document.getElementById('cropCentre').click()", { gesture: true });
      const c = await page.eval('earballLabTest.cropRect()');
      assert.deepEqual(c, { on: true, x: 25, y: 25, w: 50, h: 50 });
      await sleep(300);
      for (const y of [4, 120, 235]) assert.equal(await page.eval(BLUE_IN_ROW(y)), 0, `row ${y}: the bands are cropped away`);
      assert.match(await page.eval("document.getElementById('cropRead').textContent"), /from 25 to 75 percent across/);
    });

    // The view is the centre half of the frame, so the picture slides SPEED / (W / 2) of its
    // width a second, and "screen width in degrees" turns that into a rate.
    const screenDeg = await page.eval("Number(document.getElementById('screenDeg').value)");
    const expected = SPEED / (W / 2) * screenDeg;

    await t.test(`the estimated turn rate matches the scroll within 10% (${expected.toFixed(2)}°/s)`, async () => {
      await page.eval(setSelect('selfMotion', 'picture'));
      assert.equal(await page.eval('earballLabTest.selfMotion()'), 'picture');
      await page.eval("document.getElementById('startBtn').click()", { gesture: true });
      assert.ok(await page.waitFor('earballLabTest.Engine.running', 5000), 'the sound runs');
      await sleep(1000);
      const read = '({ u: earballLabTest.Motion.uyaw, t: performance.now(), r: earballLabTest.Motion.picture.rateOut })';
      const a = await page.eval(read), rates = [];
      for (let i = 0; i < 30; i++) { await sleep(100); rates.push((await page.eval(read)).r); }
      const b = await page.eval(read);
      const fromHeading = (b.u - a.u) / ((b.t - a.t) / 1000), meanRate = rates.reduce((s, v) => s + v, 0) / rates.length;
      t.diagnostic(`expected ${expected.toFixed(2)}°/s; heading moved at ${fromHeading.toFixed(2)}°/s; turn speed averaged ${meanRate.toFixed(2)}°/s`);
      assert.ok(Math.abs(fromHeading - expected) <= 0.1 * expected, `heading rate ${fromHeading.toFixed(2)} vs ${expected.toFixed(2)}`);
      assert.ok(Math.abs(meanRate - expected) <= 0.1 * expected, `turn speed ${meanRate.toFixed(2)} vs ${expected.toFixed(2)}`);
      assert.equal(await page.eval('earballLabTest.TurnState.state'), 'right', 'the turning state follows the estimate');
    });

    await t.test('the motion layer keeps the dot and cancels the scroll', async () => {
      await page.eval('earballLabTest.toggleMotionLayer()');
      // The dot's column in the view: its place across the crop, on the motion layer's grid.
      const cols = await page.eval('earballLabTest.Scanner.push().cols');
      const dotCol = Math.round((DOT_X - 0.25) / 0.5 * (cols - 1));
      const sample = async () => {
        await sleep(600);
        let all = 0, near = 0;
        for (let i = 0; i < 20; i++) { await sleep(80); const r = await page.eval(RESIDUAL(dotCol)); if (r) { all += r.all; near += r.near; } }
        return { all, near, away: all - near };
      };
      const pic = await sample();
      await page.eval(setSelect('selfMotion', 'none'));
      const none = await sample();
      t.diagnostic(`picture estimate: near the dot ${pic.near.toFixed(1)}, elsewhere ${pic.away.toFixed(1)}; none: elsewhere ${none.away.toFixed(1)}`);
      assert.ok(pic.near > 5, 'the dot leaves a residual');
      assert.ok(pic.near >= 3 * pic.away, 'with the estimate, the residual sits at the dot');
      assert.ok(none.away >= 10 * Math.max(pic.away, 1), 'without it, the scroll is heard as motion everywhere');
      await page.eval(setSelect('selfMotion', 'picture'));
    });

    await t.test('stopping the shared track falls back to the room', async () => {
      // [WHY] track.stop() from the page does not fire "ended"; the browser fires it when the
      // person stops sharing from its own controls, so the test fires it as the browser would.
      await page.eval("(() => { const c = window.__capture; c.stopped = true; c.track.stop(); c.track.dispatchEvent(new Event('ended')); })()");
      assert.ok(await page.waitFor("earballLabTest.Source.kind === 'scene'", 3000), 'the source is the room again');
      assert.equal(await page.eval("document.getElementById('srcScene').checked"), true);
      assert.equal(await page.eval('earballLabTest.Source.stream'), null);
      assert.match(await page.eval("document.getElementById('srcMsg').textContent"), /Screen sharing ended\. Back to the virtual room\./);
      assert.equal(await page.eval('earballLabTest.selfMotion()'), 'room');
    });

    assert.deepEqual(page.errors(), []);
    await page.close();
  } finally {
    await browser.close();
    await server.close();
  }
});
