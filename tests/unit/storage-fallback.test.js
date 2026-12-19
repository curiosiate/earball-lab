/* Storage when the browser blocks local storage: small items go into earball_ cookies (only
   values that differ from the starting ones), large ones stay in memory, and with cookies
   blocked too nothing outlasts the page. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from '../helpers/fake-dom.js';

const { jar } = installDom({ storage: 'blocked' });
const { Profiles, Store } = await import('../../assets/js/profiles.js');

test('local storage blocked: cookies for the profile list and settings, memory for records', () => {
  Profiles.init();
  assert.equal(Store.kind, 'cookie');
  const id = Profiles.idx.active;
  assert.ok(jar.has('earball_earball_profiles'));
  assert.equal(JSON.parse(decodeURIComponent(jar.get('earball_earball_profiles'))).list[0].name, 'Default');
  // Only the values that differ from the starting ones go into the cookie.
  Object.assign(Profiles.cur, { scanT: '1', vol: '30', split: false, gentle: true, theme: 'dark' });
  Profiles.saveCur();
  const cookie = JSON.parse(decodeURIComponent(jar.get(`earball_earball_p_${id}_settings`)));
  assert.deepEqual(cookie, { vol: '30', gentle: true, theme: 'dark' });
  assert.deepEqual(Profiles.readSettings(id), { vol: '30', gentle: true, theme: 'dark' });
  // Records never go into a cookie; they last as long as the page.
  Profiles.setBig('study', [{ a: 1 }]);
  assert.ok(![...jar.keys()].some(k => k.endsWith('_study')));
  assert.deepEqual(Profiles.getBig('study'), [{ a: 1 }]);
  assert.equal(Store.full, false);
  // A value too big for a cookie stays in memory, and the page says storage refused it.
  Store.set('earball:p:x:settings', JSON.stringify({ text: 'x'.repeat(5000) }));
  assert.equal(Store.full, true);
  assert.ok(!jar.has('earball_earball_p_x_settings'));
  assert.match(JSON.parse(Store.get('earball:p:x:settings')).text, /^x+$/);
  Store.remove(`earball:p:${id}:settings`);
  assert.ok(!jar.has(`earball_earball_p_${id}_settings`));
});

test('cookies blocked as well: everything is kept in memory only', () => {
  installDom({ storage: 'blocked', cookies: false });
  Store.mem = new Map(); Store.full = false;
  Store.init();
  assert.equal(Store.kind, 'memory');
  Store.set('earball:profiles', '{"a":1}');
  assert.equal(Store.get('earball:profiles'), '{"a":1}');
});
