import { CircleHelp } from 'lucide-react';
import { useHelpHref } from '@/lib/help';
import { cn } from '@/lib/cn';

/**
 * A ? that opens the User Guide, in a new tab, at the part explaining the
 * page you are on.
 */
export function HelpButton({
  tone = 'sidebar',
  className,
}: {
  /** On the navy sidebar and top bar, or on a page. */
  tone?: 'sidebar' | 'page';
  className?: string;
}) {
  const href = useHelpHref();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      aria-label="Help with this page (opens the User Guide in a new tab)"
      title="Help with this page"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-md transition-colors',
        tone === 'sidebar'
          ? 'text-sidebar-text hover:bg-sidebar-hover hover:text-white focus-visible:outline-sidebar-text'
          : 'text-ink-muted hover:bg-neutral-soft hover:text-ink',
        className,
      )}
    >
      <CircleHelp aria-hidden="true" className="size-5" />
    </a>
  );
}
