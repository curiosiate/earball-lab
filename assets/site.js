/* Shared by every page: colour theme and the navigation bar.
   Loaded in <head> without defer so the theme is set before the first paint.
   The chosen theme is kept under earball:theme in local storage, or in a earball_theme cookie
   when local storage is blocked. On the lab page each profile has its own theme, and the
   lab sets it through window.SiteTheme when a profile is switched. */
(() => {
  const root = document.documentElement;
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const KEY = 'earball:theme';

  // data-theme may be set by a host viewer or by the theme button below;
  // Bootstrap reads data-bs-theme, so mirror one onto the other.
  const apply = () => {
    const t = root.dataset.theme;
    root.dataset.bsTheme = (t === 'dark' || t === 'light') ? t : (mq.matches ? 'dark' : 'light');
  };
  const COOKIE = 'earball_theme';
  const readSaved = () => {
    try { const v = localStorage.getItem(KEY); if (v) return v; } catch (e) {}
    try { const m = document.cookie.match(/(?:^|; )earball_theme=(dark|light)(?:;|$)/); if (m) return m[1]; } catch (e) {}
    return null;
  };
  const writeSaved = t => {
    let stored = false;
    try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); stored = true; } catch (e) {}
    try {
      if (!stored && t !== 'auto') document.cookie = `${COOKIE}=${t}; path=/; max-age=31536000; SameSite=Lax`;
      else document.cookie = `${COOKIE}=; path=/; max-age=0; SameSite=Lax`;
    } catch (e) {}
  };
  const saved = readSaved();
  if ((saved === 'dark' || saved === 'light') && !root.dataset.theme) root.dataset.theme = saved;
  apply();
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  mq.addEventListener('change', apply);

  const NAMES = { auto: 'Theme: automatic', light: 'Theme: light', dark: 'Theme: dark' };
  const current = () => (root.dataset.theme === 'dark' || root.dataset.theme === 'light') ? root.dataset.theme : 'auto';
  const show = () => { const btn = document.getElementById('themeBtn'); if (btn) btn.textContent = NAMES[current()]; };
  // t: 'auto', 'light' or 'dark'. Applies it, remembers it and updates the button.
  const set = t => {
    if (t === 'dark' || t === 'light') root.dataset.theme = t; else { t = 'auto'; delete root.dataset.theme; }
    writeSaved(t); show();
  };
  window.SiteTheme = { set, get: current };

  function wireThemeButton() {
    const btn = document.getElementById('themeBtn');
    if (!btn) return;
    show();
    btn.addEventListener('click', () => set({ auto: 'light', light: 'dark', dark: 'auto' }[current()]));
  }

  // Mark the current page in the nav, in case a page forgot aria-current.
  function markNav() {
    const here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    document.querySelectorAll('.site-nav a[href]').forEach(a => {
      const target = a.getAttribute('href').split('#')[0].toLowerCase();
      if (target === here && !a.hasAttribute('aria-current')) a.setAttribute('aria-current', 'page');
    });
  }

  const ready = () => { wireThemeButton(); markNav(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
