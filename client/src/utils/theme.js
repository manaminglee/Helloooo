/**
 * Theme preference: 'dark' | 'light' | 'system'.
 * Unset means dark (the brand default). 'system' follows prefers-color-scheme
 * and updates live when the OS switches. The resolved theme is written to
 * <html data-theme> (index.html sets it before first paint to avoid a flash).
 */
export const THEME_KEY = 'hl_theme';
export const THEME_CHOICES = ['dark', 'light', 'system'];
const EVENT = 'hl-theme-change';

export function getThemeChoice() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return THEME_CHOICES.includes(v) ? v : 'dark';
  } catch {
    return 'dark';
  }
}

export function resolveTheme(choice = getThemeChoice()) {
  if (choice === 'system') {
    try {
      return window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }
  return choice === 'light' ? 'light' : 'dark';
}

export function applyTheme(resolved) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#F7F6F2' : '#0B0614');
}

export function applyStoredTheme() {
  applyTheme(resolveTheme());
}

export function setThemeChoice(choice) {
  const c = THEME_CHOICES.includes(choice) ? choice : 'dark';
  try { localStorage.setItem(THEME_KEY, c); } catch { /* private mode */ }
  applyTheme(resolveTheme(c));
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: c })); } catch { /* old browser */ }
}

/** Subscribe to choice changes (this tab, other tabs, OS switch while on 'system'). */
export function onThemeChange(fn) {
  const fire = () => { applyStoredTheme(); fn(getThemeChoice(), resolveTheme()); };
  const onStorage = (e) => { if (e.key === THEME_KEY) fire(); };
  const mq = window.matchMedia?.('(prefers-color-scheme: light)');
  const onMq = () => { if (getThemeChoice() === 'system') fire(); };
  window.addEventListener(EVENT, fire);
  window.addEventListener('storage', onStorage);
  mq?.addEventListener?.('change', onMq);
  return () => {
    window.removeEventListener(EVENT, fire);
    window.removeEventListener('storage', onStorage);
    mq?.removeEventListener?.('change', onMq);
  };
}
