import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Brand, LogoMark } from '@/components/brand/logo';
import { StrategyIllustration } from '@/components/brand/strategy-illustration';
import { SiteFooter } from '@/components/layout/site-footer';
import { HelpButton } from '@/components/layout/help-button';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { PageHeader } from '@/components/ui/page-header';
import { cn } from '@/lib/cn';

/**
 * The signed-out pages (sign in, sign up, accept an invitation): the brand
 * panel on wide screens, and one centred column for the form.
 */
export function AuthLayout({
  title,
  description,
  wide = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** A wider column, for longer forms. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-sidebar text-sidebar-text lg:flex lg:flex-col">
        <div className="px-10 pt-10 xl:px-14 xl:pt-12">
          <Brand />
        </div>
        <div className="relative min-h-0 flex-1 px-6 xl:px-10">
          <StrategyIllustration
            fit="contain"
            className="absolute inset-0 mx-auto max-w-[40rem]"
          />
        </div>
        <div className="px-10 pb-10 xl:px-14 xl:pb-12">
          <p className="text-xs font-semibold tracking-[0.18em] text-gold uppercase">
            Strategy execution, verified
          </p>
          <p className="mt-3 text-4xl leading-tight font-semibold tracking-tight text-white">
            Completion is not success.
          </p>
          <p className="mt-3 max-w-lg text-base leading-relaxed text-sidebar-text/85">
            SIMS tracks whether delivered work is creating the value your
            strategy promised, with verified figures, not opinions.
          </p>
          <ul className="mt-6 grid gap-2.5 text-sm text-sidebar-text">
            {PROMISES.map((promise) => (
              <li key={promise} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold"
                >
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
                {promise}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="relative flex min-h-dvh flex-col bg-surface">
        <div className="absolute top-4 right-4 flex items-center gap-0.5">
          <HelpButton tone="page" />
          <ThemeToggle tone="page" />
        </div>
        <main className="flex flex-1 items-center justify-center px-6 py-12">
          <div className={cn('w-full', wide ? 'max-w-xl' : 'max-w-sm')}>
            <div className="mb-10">
              <span className="lg:hidden">
                <Brand dark={false} />
              </span>
              <span className="hidden lg:block">
                <LogoMark className="size-11" />
              </span>
            </div>
            <PageHeader title={title} description={description} />
            <div className="mt-8">{children}</div>
          </div>
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}

const PROMISES = [
  'Every pillar, objective and initiative in one live view',
  'Progress and benefits counted only once verified',
  'Board packs ready the moment a period locks',
];

export { Brand };
