import { type ReactNode, useEffect } from 'react';
import { cn } from '@/lib/cn';

/**
 * The top of every screen: the way back, context line, title, description
 * and actions. The actions sit on the title's row, so they line up the same
 * on every page however long the description is. Also sets the browser tab
 * title, so history and screen readers say where the user is.
 */
export function PageHeader({
  back,
  eyebrow,
  title,
  description,
  actions,
  documentTitle,
  className,
}: {
  /** A BackLink to the page above ("Back to initiatives"). */
  back?: ReactNode;
  eyebrow?: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Tab title when it should differ from `title`. */
  documentTitle?: string;
  className?: string;
}) {
  useEffect(() => {
    document.title = `${documentTitle ?? title} · SIMS`;
  }, [documentTitle, title]);

  return (
    <header className={cn('flex flex-col', className)}>
      {back && <div className="mb-4">{back}</div>}
      {eyebrow && (
        <p className="mb-1.5 text-xs font-semibold tracking-[0.12em] text-impact-text uppercase">
          {eyebrow}
        </p>
      )}
      {/* Wraps as a whole: the actions drop below the title when both do not fit. */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight text-ink md:text-3xl">
          {title}
        </h1>
        {actions && (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {actions}
          </div>
        )}
      </div>
      {description && (
        <p className="mt-1.5 max-w-3xl text-sm text-ink-muted">{description}</p>
      )}
    </header>
  );
}
