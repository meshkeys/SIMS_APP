import { Link } from '@tanstack/react-router';
import { cn } from '@/lib/cn';

/** Oversight of the plan, or of projects and meetings (slice 48b). */
export function ViewSwitch({ view }: { view: 'plan' | 'delivery' }) {
  const tab = (active: boolean) =>
    cn(
      'rounded px-4 py-1.5 text-sm font-medium',
      active
        ? 'bg-sidebar text-white dark:bg-sidebar-active'
        : 'text-ink-muted hover:text-ink',
    );
  return (
    <nav
      aria-label="What to oversee"
      className="flex w-fit gap-1 rounded-md border border-border bg-surface p-1"
    >
      <Link
        to="/oversight"
        search={{}}
        aria-current={view === 'plan' ? 'page' : undefined}
        className={tab(view === 'plan')}
      >
        The plan
      </Link>
      <Link
        to="/oversight"
        search={{ view: 'delivery' }}
        aria-current={view === 'delivery' ? 'page' : undefined}
        className={tab(view === 'delivery')}
      >
        Projects and meetings
      </Link>
    </nav>
  );
}
