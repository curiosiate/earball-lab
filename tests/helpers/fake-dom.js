/* Just enough of a browser for the lab's modules to load under Node, and for the tests of
   settings and profiles: the form controls of index.html (ids, types, data-save, starting
   values, ranges and menu options), an element for every other id in the page, a cookie jar,
   and local storage that works, or throws as a browser that blocks it does. Nothing here
   draws or plays. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const INDEX_HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

const attrsOf = s => {
  const out = {};
  for (const m of s.matchAll(/([A-Za-z_:][\w:.-]*)(?:\s*=\s*"([^"]*)")?/g)) out[m[1].toLowerCase()] = m[2] == null ? '' : m[2];
  return out;
};
const decode = t => t.replace(/<[^>]*>/g, '').replace(/&times;/g, '×').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();

// Something that answers any call or property with itself, for canvases and the like.
const inert = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : inert(), apply: () => inert() });

class FakeElement {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase(); this.attrs = { ...attrs }; this.id = attrs.id || '';
    this.textContent = ''; this.hidden = 'hidden' in attrs; this.disabled = 'disabled' in attrs; this.children = [];
    this.dataset = {}; this.style = {}; this.listeners = {};
    const cls = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
    this.classList = { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c),
      toggle: (c, on) => { const v = on === undefined ? !cls.has(c) : !!on; if (v) cls.add(c); else cls.delete(c); return v; },
      replace: (a, b) => { if (!cls.has(a)) return false; cls.delete(a); cls.add(b); return true; } };
  }
  hasAttribute(k) { return k.toLowerCase() in this.attrs; }
  getAttribute(k) { const v = this.attrs[k.toLowerCase()]; return v === undefined ? null : v; }
  setAttribute(k, v) { this.attrs[k.toLowerCase()] = String(v); }
  removeAttribute(k) { delete this.attrs[k.toLowerCase()]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener() {}
  append(...xs) { this.children.push(...xs); }
  remove() {}
  focus() {}
  click() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getContext() { return inert(); }
  closest() { return null; }
  contains() { return false; }
}

class FakeControl extends FakeElement {
  constructor(tag, attrs, options) {
    super(tag, attrs);
    this.type = tag === 'select' ? 'select-one' : tag === 'textarea' ? 'textarea' : (attrs.type || 'text').toLowerCase();
    this.name = attrs.name || '';
    this.min = attrs.min == null ? '' : attrs.min; this.max = attrs.max == null ? '' : attrs.max;
    this.defaultChecked = 'checked' in attrs; this.checked = this.defaultChecked;
    this.options = options || [];
    if (tag === 'select') {
      const def = this.options.find(o => o.defaultSelected) || this.options[0];
      this._value = def ? def.value : '';
    } else {
      this.defaultValue = attrs.value == null ? (this.type === 'range' ? String(((+this.min || 0) + (+this.max || 100)) / 2) : '') : attrs.value;
      this._value = this.defaultValue;
    }
  }
  get value() { return this._value; }
  // A menu takes only one of its options; anything else leaves it empty, as in a browser.
  set value(v) { v = String(v); this._value = this.tagName === 'SELECT' ? (this.options.some(o => o.value === v) ? v : '') : v; }
}

function parseControls(html) {
  const els = [];
  for (const m of html.matchAll(/<(input|select|textarea)\b([^>]*)>([\s\S]*?<\/\1>)?/g)) {
    const tag = m[1], attrs = attrsOf(m[2]);
    let options;
    if (tag === 'select') options = [...(m[3] || '').matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)]
      .map(o => { const a = attrsOf(o[1]); return { value: a.value != null ? a.value : decode(o[2]), text: decode(o[2]), defaultSelected: 'selected' in a }; });
    els.push(new FakeControl(tag, attrs, options));
  }
  return els;
}

// The selectors the modules use on the page: [attr], [attr=value], [attr="value"] after an optional tag.
function matches(el, sel) {
  const m = sel.match(/^([a-z]*)((?:\[[^\]]+\])*)$/i);
  if (!m) return false;
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  for (const a of m[2].matchAll(/\[([\w-]+)(?:=("?)([^\]"]*)\2)?\]/g)) {
    const k = a[1], want = a[3];
    const have = k === 'type' ? el.type : k === 'name' ? el.name : el.getAttribute(k);
    if (have == null || (want !== undefined && have !== want)) return false;
  }
  return true;
}

/* Installs document, localStorage and the other globals the modules read. storage: 'ok' for
   working local storage, 'blocked' for one that throws on every call. cookies: whether the
   cookie jar accepts cookies. Returns the cookie jar and the storage map for inspection. */
export function installDom({ storage = 'ok', cookies = true } = {}) {
  const controls = parseControls(INDEX_HTML);
  const byId = new Map();
  for (const el of controls) if (el.id) byId.set(el.id, el);
  const ids = new Set([...INDEX_HTML.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const jar = new Map();
  const doc = {
    readyState: 'complete', documentElement: new FakeElement('html', { lang: 'en' }), body: new FakeElement('body'), activeElement: null,
    getElementById(id) { if (!ids.has(id)) return null; if (!byId.has(id)) byId.set(id, new FakeElement('div', { id })); return byId.get(id); },
    createElement: tag => new FakeElement(tag),
    createTextNode: t => ({ textContent: t }),
    querySelectorAll: sel => controls.filter(el => matches(el, sel.trim())),
    querySelector: sel => controls.find(el => matches(el, sel.trim())) || null,
    addEventListener() {},
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(s) {
      if (!cookies) return;
      const [pair, ...attrs] = s.split(';').map(x => x.trim());
      const i = pair.indexOf('='), k = pair.slice(0, i), v = pair.slice(i + 1);
      if (attrs.some(a => /^max-age=0$/i.test(a))) jar.delete(k); else jar.set(k, v);
    }
  };
  const store = new Map();
  const blocked = () => { throw new Error('storage is blocked'); };
  const localStorage = storage === 'ok'
    ? { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: k => { store.delete(k); }, clear: () => store.clear() }
    : { getItem: blocked, setItem: blocked, removeItem: blocked, clear: blocked };
  Object.assign(globalThis, { document: doc, localStorage, window: globalThis, location: { search: '', protocol: 'http:', pathname: '/index.html' },
    matchMedia: () => ({ matches: false, addEventListener() {} }), requestAnimationFrame: () => 0, confirm: () => true });
  if (!globalThis.navigator) globalThis.navigator = {};
  return { jar, store, byId };
}
