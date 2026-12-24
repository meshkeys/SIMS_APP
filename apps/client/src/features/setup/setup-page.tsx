import type { OnboardingState } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useEffect } from 'react';
import { useAuth } from '@/auth/use-auth';
import { SiteFooter } from '@/components/layout/site-footer';
import { Card } from '@/components/ui/card';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { refreshSession } from '@/lib/api/client';
import { apiKey, useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { Brand } from '@/components/brand/logo';
import { EmailReminder } from '../auth/email-reminder';
import { OrganisationStep } from './organisation-step';
import { PillarsStep } from './pillars-step';
import {
  type Intent,
  isLive,
  LIVE_STEPS,
  resumeStep,
  type StepNumber,
  STEPS,
} from './setup-helpers';
import { TeamStep } from './team-step';
import { VisionStep } from './vision-step';

const route = getRouteApi('/setup');

/**
 * Workspace set-up: four short steps, the organisation, its vision, the
 * pillars it is built around and the heads of unit who take it on, each
 * saved on its own and resumed where it stopped. New workspaces open here
 * until set-up is done; the rest of the plan is filled in on the Plan page.
 */
export function SetupPage() {
  const state = useApiQuery('getOnboarding', {});
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="bg-sidebar text-sidebar-text">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <Brand />
            <span className="hidden text-sm text-sidebar-muted sm:inline">
              ·{' '}
              {state.data && isLive(state.data)
                ? 'Update your strategy'
                : 'Set up your workspace'}
            </span>
          </div>
          {state.data &&
            (isLive(state.data) ? (
              <Link
                to="/admin"
                className="text-sm text-white underline underline-offset-4 hover:no-underline"
              >
                Back to the app
              </Link>
            ) : (
              <Progress state={state.data} />
            ))}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-8">
        <EmailReminder />
        {state.isPending ? (
          <>
            <output className="sr-only">Loading your set-up…</output>
            <Skeleton className="h-96" />
          </>
        ) : state.isError ? (
          <Card>
            <ErrorState
              error={state.error}
              onRetry={() => void state.refetch()}
            />
          </Card>
        ) : (
          <Wizard state={state.data} />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

/** The step being shown: the one asked for, never beyond where set-up has got to. */
function useCurrentStep(state: OnboardingState): StepNumber {
  const { step } = route.useSearch();
  if (isLive(state)) {
    return step && LIVE_STEPS.includes(step as StepNumber)
      ? (step as StepNumber)
      : 2;
  }
  const furthest = resumeStep(state);
  return step && step <= furthest ? (step as StepNumber) : furthest;
}

function Progress({ state }: { state: OnboardingState }) {
  const current = useCurrentStep(state);
  return (
    <div className="flex items-center gap-3 text-sm">
      <span>
        Step {current} of {STEPS.length}
      </span>
      <span
        aria-hidden="true"
        className="h-1.5 w-40 overflow-hidden rounded-full bg-white/20"
      >
        <span
          className="block h-full rounded-full bg-white"
          style={{ width: `${(current / STEPS.length) * 100}%` }}
        />
      </span>
    </div>
  );
}

function Wizard({ state }: { state: OnboardingState }) {
  const current = useCurrentStep(state);
  const live = isLive(state);
  const furthest = live ? STEPS.length : resumeStep(state);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { signOut } = useAuth();

  const title = STEPS[current - 1]!.title;
  // Arriving without a step, pin the one shown in the address: saving part
  // of a step (e.g. the framework, before adding a pillar) must not move
  // the wizard on. Only on arrival: while moving between steps the address
  // can briefly run ahead of the saved progress.
  const { step: requested } = route.useSearch();
  useEffect(() => {
    if (requested === undefined) {
      void navigate({ to: '/setup', search: { step: current }, replace: true });
    }
  }, [requested, current, navigate]);
  // Each step starts at the top of the page, and names itself in the tab.
  useEffect(() => {
    window.scrollTo?.({ top: 0 });
    document.title = `${live ? 'Update strategy' : 'Set up'}: ${title} · SIMS`;
  }, [current, title, live]);

  const goTo = (step: number) =>
    void navigate({ to: '/setup', search: { step } });

  const onSaved = async (next: OnboardingState, intent: Intent) => {
    queryClient.setQueryData(apiKey('getOnboarding', {}), next);
    if (live) {
      // Revisiting: the map and screens show the update straight away.
      await queryClient.invalidateQueries();
      const next = LIVE_STEPS.find((n) => n > current);
      if (intent === 'later' || !next) {
        await navigate({ to: '/strategy' });
      } else goTo(next);
    } else if (intent === 'later') {
      await signOut();
      await navigate({ to: '/login' });
    } else if (next.status === 'ACTIVE') {
      // The session still says "onboarding" until it is refreshed.
      await refreshSession();
      // Next comes the plan under the pillars.
      await navigate({ to: '/plan' });
    } else {
      goTo(Math.min(current + 1, STEPS.length));
    }
  };
  // Back goes to the step before (only the strategy steps, once live).
  const previous = live
    ? [...LIVE_STEPS].reverse().find((n) => n < current)
    : current > 1
      ? current - 1
      : undefined;
  const props = {
    state,
    onSaved: (next: OnboardingState, intent: Intent) =>
      void onSaved(next, intent),
    onBack: previous ? () => goTo(previous) : undefined,
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Set-up steps">
        <ol className="flex flex-col gap-1">
          {STEPS.map((step, index) => {
            const number = index + 1;
            // Once live, the other steps are in Administration.
            if (live && !LIVE_STEPS.includes(number as StepNumber)) return null;
            const done = !live && state.step >= number;
            const reachable = number <= furthest;
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium',
                    done
                      ? 'border-primary bg-primary text-on-primary'
                      : number === current
                        ? 'border-primary text-primary'
                        : 'border-border-strong text-ink-muted',
                  )}
                >
                  {done ? <Check className="size-4" /> : number}
                </span>
                <span>
                  <span className="block text-sm font-medium text-ink">
                    {step.title}
                    {done && <span className="sr-only"> (saved)</span>}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {step.note}
                  </span>
                </span>
              </>
            );
            const classes = cn(
              'flex items-center gap-3 rounded-md px-3 py-2',
              number === current && 'bg-surface shadow-card',
            );
            return (
              <li key={step.key}>
                {number === current ? (
                  // The open step is where you are, not a link to it.
                  <span aria-current="step" className={classes}>
                    {content}
                  </span>
                ) : reachable ? (
                  <Link
                    to="/setup"
                    search={{ step: number }}
                    className={cn(classes, 'hover:bg-surface')}
                  >
                    {content}
                  </Link>
                ) : (
                  <span className={cn(classes, 'opacity-70')}>{content}</span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="setup-step-title" className="min-w-0">
        <h1 id="setup-step-title" className="sr-only">
          {live
            ? `Update your strategy: ${title}`
            : `Set up your workspace, step ${current} of ${STEPS.length}: ${title}`}
        </h1>
        {current === 1 && <OrganisationStep {...props} />}
        {current === 2 && <VisionStep {...props} />}
        {current === 3 && <PillarsStep {...props} />}
        {current === 4 && <TeamStep {...props} />}
      </section>
    </div>
  );
}
