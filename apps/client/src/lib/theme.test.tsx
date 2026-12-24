import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import {
  readThemeChoice,
  resolveTheme,
  setThemeChoice,
  startTheme,
  THEME_STORAGE_KEY,
} from './theme';

let deviceDark = false;
const changeListeners = new Set<() => void>();

beforeEach(() => {
  deviceDark = false;
  changeListeners.clear();
  window.localStorage.clear();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return deviceDark;
      },
      addEventListener: (_: string, listener: () => void) =>
        changeListeners.add(listener),
      removeEventListener: (_: string, listener: () => void) =>
        changeListeners.delete(listener),
    })),
  );
  startTheme();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
});

describe('theme', () => {
  it('follows the device until a choice is made', () => {
    expect(readThemeChoice()).toBe('system');
    expect(resolveTheme('system')).toBe('light');
    deviceDark = true;
    expect(resolveTheme('system')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });

  it('keeps the choice in the browser and applies it to the page', () => {
    setThemeChoice('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    setThemeChoice('system');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('ignores a stored value it does not know', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(readThemeChoice()).toBe('system');
  });

  it('switches between light and dark with one click', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    await user.click(
      screen.getByRole('button', { name: 'Switch to dark mode' }),
    );
    expect(document.documentElement.dataset.theme).toBe('dark');

    await user.click(
      screen.getByRole('button', { name: 'Switch to light mode' }),
    );
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });
});
