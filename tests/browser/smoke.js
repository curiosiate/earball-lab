/* The browser smoke test: serves the site from a local static server, at the root and under
   the /earball-lab/ subpath a GitHub Pages project site uses, and drives headless Chrome or
   Chromium. It checks that every page returns 200 and loads with no console error, that the
   sound starts in both audio engines, that the ball circles past 360 degrees, and that a
   page opened from file:// says in words why the lab cannot start.

   Run: node tests/browser/smoke.js. Chrome is found on PATH or through CHROME_PATH; without
   it the test is skipped. No network is used: requests that leave the local server (the
   Bootstrap stylesheet) are answered with an empty file. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import { pathToFileURL } from 'node:url';
import { findChrome, launch } from './cdp.js';
import { serve, SUBPATH } from './server.js';
import { ROOT } from '../helpers/fake-dom.js';

const PAGES = ['index.html', 'about.html', 'how-it-works.html', 'study.html', 'accessibility.html', 'links.html', 'credits.html'];
const BASES = ['/', SUBPATH];
const chrome = findChrome();
const skip = chrome ? false : 'no Chrome or Chromium found on PATH; set CHROME_PATH to run it';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const status = url => new Promise((res, rej) => get(url, r => { r.resume(); res(r.statusCode); }).on('error', rej));
// Hides the AudioWorklet, so the lab falls back to the ScriptProcessor engine.
const NO_WORKLET = "Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', { get: () => undefined, configurable: true });";

test('browser smoke test', { skip, timeout: 180000 }, async t => {
  const server = await serve(ROOT.replace(/[\\/]$/, ''));
  const browser = await launch(chrome);
  try {
    for (const base of BASES) {
      await t.test(`every page returns 200 and loads without console errors, served at ${base}`, async () => {
        const page = await browser.newPage();
        await page.offline(server.origin);
        for (const name of [''].concat(PAGES)) {
          const url = server.origin + base + name;
          assert.equal(await status(url), 200, url);
          await page.goto(url);
          await sleep(name === '' || name === 'index.html' ? 800 : 150);
          assert.deepEqual(page.errors(), [], url);
          if (name === '' || name === 'index.html') {
            assert.equal(await page.eval('document.documentElement.dataset.labReady'), 'true', 'the lab started');
            assert.equal(await page.eval("document.getElementById('labStartError').hidden"), true);
            assert.ok(await page.waitFor("/^In use: \"/.test(document.getElementById('qsActive').textContent)", 5000), 'the default questions loaded');
          }
        }
        await page.close();
      });

      for (const engine of ['AudioWorklet', 'ScriptProcessor']) {
        await t.test(`the sound starts in the ${engine} engine, served at ${base}`, async () => {
          const page = await browser.newPage();
          await page.offline(server.origin);
          if (engine === 'ScriptProcessor') await page.beforeLoad(NO_WORKLET);
          await page.goto(`${server.origin}${base}index.html?selftest`);
          await page.eval("document.getElementById('startBtn').click()", { gesture: true });
          assert.ok(await page.waitFor('window.earballLabTest.Engine.running', 5000), 'the engine runs');
          assert.equal(await page.eval('earballLabTest.Engine.kind'), engine);
          // Sweeps arrive from the synth: the lag of a finished sweep is measured.
          assert.ok(await page.waitFor('earballLabTest.Stats.last.lag != null', 6000), 'a sweep was heard');
          assert.match(await page.eval("document.getElementById('stEngine').textContent"), new RegExp(`^${engine} · \\d+\\.\\d kHz`));
          assert.deepEqual(page.errors(), []);
          await page.close();
        });
      }

      await t.test(`the ball circles the room past 360 degrees, served at ${base}`, async () => {
        const page = await browser.newPage();
        await page.offline(server.origin);
        await page.goto(`${server.origin}${base}index.html?selftest`);
        await page.eval("(() => { const el = document.getElementById('ballSpeed'); el.value = '120'; el.dispatchEvent(new Event('input', { bubbles: true })); })()");
        let total = 0, last = await page.eval('earballLabTest.Scene.ballPhase');
        const t0 = Date.now();
        while (total < 370 && Date.now() - t0 < 12000) {
          await sleep(100);
          const now = await page.eval('earballLabTest.Scene.ballPhase');
          total += ((now - last) % 360 + 360) % 360; last = now;
        }
        assert.ok(total >= 370, `the ball went ${total.toFixed(0)} degrees round`);
        assert.deepEqual(page.errors(), []);
        await page.close();
      });
    }

    await t.test('opened from file://, the lab says in words why it cannot start', async () => {
      const page = await browser.newPage();
      await page.goto(pathToFileURL(ROOT).href + 'index.html');
      assert.ok(await page.waitFor("!document.getElementById('labStartError').hidden", 5000), 'the message is shown');
      const text = await page.eval("document.getElementById('labStartError').textContent");
      assert.match(text, /opened straight from a file on disk/);
      assert.match(text, /python3 -m http\.server/);
      await page.close();
    });
  } finally {
    await browser.close();
    await server.close();
  }
});
