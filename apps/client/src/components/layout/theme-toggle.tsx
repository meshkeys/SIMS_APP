import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/cn';

/**
 * One click between light and dark, beside the bell. The account menu also
 * offers "Match device".
 */
export function ThemeToggle({
  tone = 'sidebar',
  className,
}: {
  /** On the navy sidebar and top bar, or on a page. */
  tone?: 'sidebar' | 'page';
  className?: string;
}) {
  const { theme, setChoice } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const Icon = theme === 'dark' ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={() => setChoice(next)}
      aria-label={
        next === 'dark' ? 'Switch to dark mode' : 'Switch to light mode'
      }
      title={next === 'dark' ? 'Dark mode' : 'Light mode'}
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-md transition-colors',
        tone === 'sidebar'
          ? 'text-sidebar-text hover:bg-sidebar-hover hover:text-white focus-visible:outline-sidebar-text'
          : 'text-ink-muted hover:bg-neutral-soft hover:text-ink',
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
    </button>
  );
}
