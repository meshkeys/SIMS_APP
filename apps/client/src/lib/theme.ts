import { useSyncExternalStore } from 'react';

/**
 * Light or dark: each person's choice, kept in this browser. "Match device"
 * (the default) follows the computer's or phone's own setting and changes
 * with it. public/theme-init.js applies the same choice before the page
 * paints, so a dark choice never flashes white; keep the two in step.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

export const THEME_CHOICES: readonly { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match device' },
];

export const THEME_STORAGE_KEY = 'sims-theme';

/** The browser bar colour on phones: the navy of the top bar. */
const BAR_COLOUR: Record<Theme, string> = {
  light: '#0c1a2e',
  dark: '#0b1220',
};

const listeners = new Set<() => void>();

/** The choice for this visit when the browser will not keep it. */
let unsaved: ThemeChoice | null = null;

function darkQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
}

export function readThemeChoice(): ThemeChoice {
  if (unsaved) return unsaved;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system')
      return stored;
  } catch {
    // Storage blocked (private mode, policy): fall back to the device.
  }
  return 'system';
}

export function resolveTheme(choice: ThemeChoice): Theme {
  if (choice !== 'system') return choice;
  return darkQuery()?.matches ? 'dark' : 'light';
}

function applyTheme(): void {
  const theme = resolveTheme(readThemeChoice());
  const root = document.documentElement;
  root.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', BAR_COLOUR[theme]);
}

function notify(): void {
  applyTheme();
  for (const listener of listeners) listener();
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // Not kept, but still applied for this visit.
    unsaved = choice;
  }
  notify();
}

let started = false;

/**
 * Applies the choice and follows changes: the device switching between light
 * and dark, and the choice changing in another tab. Call once at start-up.
 */
export function startTheme(): void {
  applyTheme();
  if (started) return;
  started = true;
  darkQuery()?.addEventListener('change', notify);
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) notify();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): string {
  const choice = readThemeChoice();
  return `${choice}:${resolveTheme(choice)}`;
}

/** The current choice, the theme it gives, and a way to change it. */
export function useTheme(): {
  choice: ThemeChoice;
  theme: Theme;
  setChoice: (choice: ThemeChoice) => void;
} {
  const [choice, theme] = useSyncExternalStore(
    subscribe,
    snapshot,
    () => 'system:light',
  ).split(':') as [ThemeChoice, Theme];
  return { choice, theme, setChoice: setThemeChoice };
}
