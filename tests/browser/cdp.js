/* A minimal Chrome DevTools Protocol client over --remote-debugging-pipe, with no
   dependencies: Chrome reads commands on file descriptor 3 and writes replies and events on
   file descriptor 4, each message JSON ended by a NUL byte. Also finds Chrome or Chromium on
   PATH or through the CHROME_PATH environment variable. */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'chrome.exe', 'msedge'];

/* The Chrome or Chromium executable: CHROME_PATH (or CHROME_BIN) when set, else the first of
   the usual names found on PATH. null when there is none. */
export function findChrome() {
  for (const v of [process.env.CHROME_PATH, process.env.CHROME_BIN]) if (v && existsSync(v)) return v;
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!dir) continue;
    for (const n of NAMES) { const p = join(dir, n); if (existsSync(p)) return p; }
  }
  return null;
}

/* Starts headless Chrome and returns a browser: send(method, params, sessionId) resolves with
   the result, on(fn) receives every event, newPage() opens a tab and close() ends it all. */
export async function launch(exe, extraArgs = []) {
  const profile = mkdtempSync(join(tmpdir(), 'earball-chrome-'));
  const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-gpu', '--window-size=1280,900', ...extraArgs];
  if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
  const proc = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  proc.stderr.resume();
  const out = proc.stdio[3], inp = proc.stdio[4];
  let id = 0, buf = '';
  const waiting = new Map(), listeners = new Set();
  inp.on('data', chunk => {
    buf += chunk.toString('utf8');
    let k;
    while ((k = buf.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buf.slice(0, k)); buf = buf.slice(k + 1);
      if (msg.id != null && waiting.has(msg.id)) {
        const w = waiting.get(msg.id); waiting.delete(msg.id);
        if (msg.error) w.reject(new Error(`${w.method}: ${msg.error.message}`)); else w.resolve(msg.result);
      } else for (const fn of listeners) fn(msg);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const msg = { id: ++id, method, params }; if (sessionId) msg.sessionId = sessionId;
    waiting.set(msg.id, { resolve, reject, method });
    out.write(JSON.stringify(msg) + '\0');
  });
  const exited = new Promise(res => proc.on('exit', res));
  const browser = {
    send, on: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    async newPage() {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      return makePage(browser, targetId, sessionId);
    },
    async close() {
      try { await Promise.race([send('Browser.close'), new Promise(r => setTimeout(r, 2000))]); } catch (e) { /* already gone */ }
      if (proc.exitCode == null) proc.kill('SIGKILL');
      await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
      try { rmSync(profile, { recursive: true, force: true }); } catch (e) { /* left for the system to clean */ }
    }
  };
  await send('Browser.getVersion');
  return browser;
}

/* One tab: errors() lists console errors, uncaught exceptions and failed loads seen so far;
   goto(url) loads a page and waits for its load event; eval(expr) returns a value; offline()
   answers every request that does not go to the local server with an empty 200 response, so
   the test never touches the network (Bootstrap's stylesheet from its CDN, for one). */
function makePage(browser, targetId, sessionId) {
  const s = (m, p) => browser.send(m, p, sessionId);
  const errs = [], loads = [];
  let localPrefix = null;
  browser.on(msg => {
    if (msg.sessionId !== sessionId) return;
    const p = msg.params || {};
    if (msg.method === 'Runtime.exceptionThrown') errs.push('exception: ' + (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text));
    else if (msg.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert')) errs.push('console: ' + p.args.map(a => a.value != null ? a.value : a.description).join(' '));
    else if (msg.method === 'Log.entryAdded' && p.entry.level === 'error') errs.push('log: ' + p.entry.text + (p.entry.url ? ' ' + p.entry.url : ''));
    else if (msg.method === 'Page.loadEventFired') { const w = loads.shift(); if (w) w(); }
    else if (msg.method === 'Fetch.requestPaused') {
      const local = localPrefix && p.request.url.startsWith(localPrefix);
      if (local) s('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
      else {
        const type = /\.css(\?|$)/.test(p.request.url) ? 'text/css' : 'text/plain';
        s('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: type }], body: '' }).catch(() => {});
      }
    }
  });
  const page = {
    send: s,
    async init() { await s('Page.enable'); await s('Runtime.enable'); await s('Log.enable'); return page; },
    async offline(prefix) { localPrefix = prefix; await s('Fetch.enable', { patterns: [{ urlPattern: '*' }] }); },
    async beforeLoad(source) { await s('Page.addScriptToEvaluateOnNewDocument', { source }); },
    errors: () => errs.slice(),
    clearErrors() { errs.length = 0; },
    async goto(url, timeout = 20000) {
      const loaded = new Promise((res, rej) => { loads.push(res); setTimeout(() => rej(new Error('load timeout: ' + url)), timeout); });
      await s('Page.navigate', { url });
      await loaded;
    },
    async eval(expression, { gesture = false } = {}) {
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: gesture });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text) + '\n' + expression.slice(0, 200));
      return r.result.value;
    },
    async waitFor(expression, timeout = 10000, every = 50) {
      const t0 = Date.now();
      for (;;) {
        if (await page.eval(expression)) return true;
        if (Date.now() - t0 > timeout) return false;
        await new Promise(r => setTimeout(r, every));
      }
    },
    close: () => browser.send('Target.closeTarget', { targetId })
  };
  return page.init();
}
