import { Link, useRouterState } from '@tanstack/react-router';
import { useSession } from '@/auth/use-auth';
import { hasAnyRole } from '@/lib/access';
import { cn } from '@/lib/cn';
import { onPage, sectionOf } from './nav';

/**
 * The tabs of the section the current page belongs to (ADR-062), such as
 * Overview, Exceptions and Quarterly review in the Command Centre. Hidden
 * when the caller can open only one of them.
 */
export function SectionTabs() {
  const session = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const section = sectionOf(pathname);
  if (!section) return null;
  const tabs = section.tabs.filter(
    (t) => !t.roles || hasAnyRole(session, t.roles),
  );
  if (tabs.length < 2) return null;

  return (
    <nav
      aria-label={section.label}
      className="mb-6 flex gap-1 overflow-x-auto border-b border-border"
    >
      {tabs.map((tab) => {
        const active = onPage(pathname, tab.to);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            activeOptions={{ exact: true }}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors',
              active
                ? 'border-gold text-ink'
                : 'border-transparent text-ink-muted hover:border-border hover:text-ink',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
