/**
 * Theme registry.
 *
 * Every theme is purely cosmetic: the same tools, the same data, the same
 * behaviour. All colour values live in `styles.css` under `[data-theme="..."]`
 * so the first paint is never wrong; this module only owns the metadata used to
 * build the picker plus the plumbing for choosing and persisting a theme.
 */

export const themeStorageKey = 'sprinkler-planner-theme';

export const THEMES = [
  {
    id: 'linen',
    label: 'Linen',
    tagline: 'Woven ivory canvas, sage ink',
    mode: 'light',
    material: 'Fabric',
    swatch: ['#efe6d4', '#2f7d63', '#c2803a']
  },
  {
    id: 'kraft',
    label: 'Kraft',
    tagline: 'Brown paper and terracotta',
    mode: 'light',
    material: 'Paper',
    swatch: ['#dcc9a6', '#b0521d', '#3a2f21']
  },
  {
    id: 'deckle',
    label: 'Deckle',
    tagline: 'Hand-made sheet, ballpoint ink',
    mode: 'light',
    material: 'Paper',
    swatch: ['#f2ece0', '#2f3c58', '#a9bfd0']
  },
  {
    id: 'botanical',
    label: 'Botanical',
    tagline: 'Herbarium vellum, pressed green',
    mode: 'light',
    material: 'Vellum',
    swatch: ['#edf0e4', '#3f7a3a', '#b78b2f']
  },
  {
    id: 'blueprint',
    label: 'Blueprint',
    tagline: 'Cyanotype drafting sheet',
    mode: 'dark',
    material: 'Blueprint',
    swatch: ['#0f2740', '#79cdf5', '#eaf4ff']
  },
  {
    id: 'architectural',
    label: 'Architectural',
    tagline: 'Measured navy grid, drawing-set type',
    mode: 'dark',
    material: 'Drafting film',
    swatch: ['#102942', '#72d7ff', '#f6e7bb']
  },
  {
    id: 'slate',
    label: 'Slate',
    tagline: 'Charcoal weave, warm chalk',
    mode: 'dark',
    material: 'Fabric',
    swatch: ['#1e2321', '#5fd0a6', '#e7e0d3']
  },
  {
    id: 'nocturne',
    label: 'Nocturne',
    tagline: 'Midnight velvet and amber',
    mode: 'dark',
    material: 'Velvet',
    swatch: ['#191527', '#e0a83f', '#b48ee8']
  }
];

export const defaultThemeId = 'linen';

const listeners = new Set();

export function getTheme(id) {
  return THEMES.find((theme) => theme.id === id) || null;
}

export function getActiveThemeId() {
  return document.documentElement.getAttribute('data-theme') || defaultThemeId;
}

export function getActiveTheme() {
  return getTheme(getActiveThemeId()) || getTheme(defaultThemeId);
}

/** Resolve whichever theme should be shown before the user has ever picked one. */
export function resolvePreferredThemeId() {
  const stored = localStorage.getItem(themeStorageKey);
  if (getTheme(stored)) return stored;

  // Legacy values from the old light/dark toggle.
  if (stored === 'dark') return 'slate';
  if (stored === 'light') return 'linen';

  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return prefersDark ? 'slate' : defaultThemeId;
}

export function applyTheme(id, { persist = true } = {}) {
  const theme = getTheme(id) || getTheme(defaultThemeId);
  const root = document.documentElement;
  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-theme-mode', theme.mode);
  if (persist) localStorage.setItem(themeStorageKey, theme.id);
  listeners.forEach((listener) => listener(theme));
  return theme;
}

export function onThemeChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Read a scene colour token off the document root. Scene colours are declared as
 * CSS custom properties so a theme is described in exactly one place.
 */
export function readThemeToken(name, fallback = '#000000') {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}
