import { type ReactNode, useEffect } from 'react';

/**
 * The navy banner at the top of a headline page (Command Centre,
 * Performance): context line, optional kicker (e.g. a greeting), the page
 * title, actions on the right, and the page's key figure underneath.
 * Sets the browser tab title like PageHeader.
 */
export function HeroBanner({
  context,
  kicker,
  title,
  description,
  documentTitle,
  actions,
  children,
}: {
  context?: ReactNode;
  kicker?: ReactNode;
  title: string;
  description?: ReactNode;
  documentTitle?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  useEffect(() => {
    document.title = `${documentTitle ?? title} · SIMS`;
  }, [documentTitle, title]);

  return (
    <header className="relative overflow-hidden rounded-card bg-sidebar text-sidebar-text shadow-card dark:ring-1 dark:ring-white/5">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 size-80 rounded-full bg-gold/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.04)_1px,transparent_1px)] bg-[size:40px_40px]"
      />
      <div className="relative flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            {context && <p className="text-sm text-sidebar-muted">{context}</p>}
            {kicker && (
              <p className="mt-3 text-sm font-medium text-gold">{kicker}</p>
            )}
            <h1
              className={
                kicker
                  ? 'mt-1 text-2xl font-semibold tracking-tight text-white md:text-3xl'
                  : 'mt-2 text-2xl font-semibold tracking-tight text-white md:text-3xl'
              }
            >
              {title}
            </h1>
            {description && (
              <p className="mt-2 max-w-2xl text-sm text-sidebar-text/80">
                {description}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              {actions}
            </div>
          )}
        </div>
        {children}
      </div>
    </header>
  );
}
