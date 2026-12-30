import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { z } from 'zod';
import { ONBOARDING_ROLES } from '@sims/contracts';
import { type Auth, safeRedirect } from '@/auth/use-auth';
import { hasAnyRole } from '@/lib/access';
import { AppShell } from '@/components/layout/app-shell';
import { ErrorState } from '@/components/ui/states';
import { LoginPage } from '@/features/auth/login-page';
import { registerSearchSchema } from '@/features/initiatives/register-search';
import { PLAN_TABS } from '@/features/plan/plan-tabs';
import { NotFound } from '@/features/placeholder/coming-soon';

export interface RouterContext {
  auth: Auth;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: ({ error, reset }) => (
    <ErrorState
      error={error}
      onRetry={reset}
      title="This page failed to load"
    />
  ),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: z.object({
    redirect: z.string().optional(),
    /** A message to show, e.g. after a password reset. */
    notice: z.enum(['password-reset']).optional().catch(undefined),
  }),
  beforeLoad: ({ context, search }) => {
    if (context.auth.status === 'authenticated') {
      throw redirect({ to: safeRedirect(search.redirect) });
    }
  },
  component: LoginPage,
});

const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  beforeLoad: ({ context }) => {
    if (context.auth.status === 'authenticated') throw redirect({ to: '/' });
  },
  component: lazyRouteComponent(
    () => import('@/features/auth/signup-page'),
    'SignupPage',
  ),
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  validateSearch: z.object({ email: z.string().optional().catch(undefined) }),
  beforeLoad: ({ context }) => {
    if (context.auth.status === 'authenticated') throw redirect({ to: '/' });
  },
  component: lazyRouteComponent(
    () => import('@/features/auth/forgot-password-page'),
    'ForgotPasswordPage',
  ),
});

/** Where "forgot password" emails link. Open whether signed in or not. */
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  validateSearch: z.object({ token: z.string().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/auth/reset-password-page'),
    'ResetPasswordPage',
  ),
});

/** Where "confirm your email" links point. Open whether signed in or not. */
const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  validateSearch: z.object({ token: z.string().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/auth/verify-email-page'),
    'VerifyEmailPage',
  ),
});

/** Where invitation emails link. Open whether signed in or not. */
const acceptInvitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accept-invitation',
  validateSearch: z.object({ token: z.string().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/auth/accept-invitation-page'),
    'AcceptInvitationPage',
  ),
});

/** True while the workspace is being set up by someone who can set it up. */
const mustFinishSetup = (auth: Auth) =>
  auth.session?.organisation.status === 'ONBOARDING' &&
  hasAnyRole(auth.session, ONBOARDING_ROLES);

/** After go-live the strategy steps can be reopened, from Administration. */
const canRevisitSetup = (auth: Auth) =>
  auth.session?.organisation.status === 'ACTIVE' &&
  hasAnyRole(auth.session, ONBOARDING_ROLES);

/** Workspace set-up: its own full-screen layout, outside the shell. */
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  validateSearch: z.object({
    step: z.coerce.number().int().min(1).max(4).optional().catch(undefined),
  }),
  beforeLoad: ({ context, location }) => {
    if (context.auth.status !== 'authenticated') {
      throw redirect({ to: '/login', search: { redirect: location.href } });
    }
    if (!mustFinishSetup(context.auth) && !canRevisitSetup(context.auth)) {
      throw redirect({ to: '/' });
    }
  },
  component: lazyRouteComponent(
    () => import('@/features/setup/setup-page'),
    'SetupPage',
  ),
});

/** Everything behind sign-in shares the shell. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: ({ context, location }) => {
    if (context.auth.status !== 'authenticated') {
      throw redirect({
        to: '/login',
        search: { redirect: location.href === '/' ? undefined : location.href },
      });
    }
    // A new workspace opens the set-up wizard until set-up is finished.
    if (mustFinishSetup(context.auth)) throw redirect({ to: '/setup' });
  },
  component: AppShell,
});

/** Each screen loads on demand, so the first visit downloads only what it shows. */
const dashboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  validateSearch: z.object({ elementId: z.uuid().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/dashboard/dashboard-page'),
    'DashboardPage',
  ),
});

const myWorkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/my-work',
  component: lazyRouteComponent(
    () => import('@/features/my-work/my-work-page'),
    'MyWorkPage',
  ),
});

const alertsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/alerts',
  component: lazyRouteComponent(
    () => import('@/features/alerts/alerts-page'),
    'AlertsPage',
  ),
});

/** What the organisation watches outside (slice 51a, ADR-056). */
const indicatorsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/indicators',
  component: lazyRouteComponent(
    () => import('@/features/indicators/indicators-page'),
    'IndicatorsPage',
  ),
});
const indicatorsBulkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/indicators/bulk',
  component: lazyRouteComponent(
    () => import('@/features/indicators/indicators-bulk-page'),
    'IndicatorsBulkPage',
  ),
});
const indicatorRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/indicators/$id',
  component: lazyRouteComponent(
    () => import('@/features/indicators/indicator-page'),
    'IndicatorPage',
  ),
});

const myUpdatesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/my-updates',
  // Which of the caller's updates is open, so it can be linked to.
  validateSearch: z.object({
    initiative: z.uuid().optional().catch(undefined),
    /** Which open cycle, when several are (slice 56g). */
    period: z.uuid().optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/updates/my-updates-page'),
    'MyUpdatesPage',
  ),
});

const reviewsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/reviews',
  validateSearch: z.object({
    stage: z
      .enum([
        'with-line-manager',
        'to-verify',
        'with-sponsor',
        'challenged',
        'approved',
        'all',
      ])
      .optional()
      .catch(undefined),
    initiative: z.uuid().optional().catch(undefined),
    /** Which open cycle, when several are (slice 56g). */
    period: z.uuid().optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/updates/reviews-page'),
    'ReviewsPage',
  ),
});

const strategyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/strategy',
  // The selected element is in the URL, so it can be shared.
  validateSearch: z.object({ element: z.uuid().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/strategy/strategy-map-page'),
    'StrategyMapPage',
  ),
});

/** Objectives, initiatives and tasks, added under the Board's pillars. */
const planRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/plan',
  validateSearch: z.object({
    tab: z.enum(PLAN_TABS).optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/plan/plan-page'),
    'PlanPage',
  ),
});

/** What is missing, overdue or off track; the pillar is in the URL. */
const oversightRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/oversight',
  validateSearch: z.object({
    pillar: z.uuid().optional().catch(undefined),
    view: z.enum(['delivery']).optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/oversight/oversight-page'),
    'OversightPage',
  ),
});

/** The quarterly realignment review (slice 51f); the review shown is in the URL. */
const realignmentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/realignment',
  validateSearch: z.object({
    review: z.uuid().optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/realignment/realignment-page'),
    'RealignmentPage',
  ),
});

/** Board questions: every question and intervention, by status (ADR-070). */
const questionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/questions',
  validateSearch: z.object({
    status: z
      .enum(['OPEN', 'ANSWERED', 'CLOSED', 'ALL'])
      .optional()
      .catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/questions/questions-page'),
    'QuestionsPage',
  ),
});

/** Every company of the group side by side (slice 56d, ADR-076). */
const groupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/group',
  component: lazyRouteComponent(
    () => import('@/features/group/group-page'),
    'GroupPage',
  ),
});

/** Bulk set-up from a spreadsheet, for the Strategy Office (ADR-041). */
const bulkSetupRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/plan/bulk',
  component: lazyRouteComponent(
    () => import('@/features/plan/bulk-setup-page'),
    'BulkSetupPage',
  ),
});

/** Register filters live in the URL, so any view can be shared. */
const initiativesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/initiatives',
  validateSearch: registerSearchSchema,
  component: lazyRouteComponent(
    () => import('@/features/initiatives/register-page'),
    'RegisterPage',
  ),
});

const proposeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/initiatives/new',
  // Opened from the strategy map with the objective it will deliver.
  validateSearch: z.object({ objective: z.uuid().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/initiatives/propose-page'),
    'ProposePage',
  ),
});

const initiativeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/initiatives/$id',
  // The open tab is in the URL (e.g. ?tab=risks), so it can be linked to.
  validateSearch: z.object({
    tab: z
      .enum([
        'overview',
        'milestones',
        'benefits',
        'risks',
        'assumptions',
        'dependencies',
        'changes',
        'conversation',
        // Before the Conversation tab (slice 59), links went to Questions.
        'questions',
      ])
      .optional()
      .catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/initiative/initiative-page'),
    'InitiativePage',
  ),
});

const performanceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/performance',
  // The year on show is in the URL, so a view can be shared.
  validateSearch: z.object({
    year: z.coerce.number().int().optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/performance/performance-page'),
    'PerformancePage',
  ),
});

const kpiActualsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/performance/actuals',
  validateSearch: z.object({ period: z.uuid().optional().catch(undefined) }),
  component: lazyRouteComponent(
    () => import('@/features/performance/kpi-actuals-page'),
    'KpiActualsPage',
  ),
});

const risksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/risks',
  // Filters and the open escalation are in the URL, so a view can be shared.
  validateSearch: z.object({
    level: z.coerce.number().int().min(1).max(10).optional().catch(undefined),
    likelihood: z.coerce
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .catch(undefined),
    impact: z.coerce.number().int().min(1).max(5).optional().catch(undefined),
    escalation: z.uuid().optional().catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/escalations/escalation-centre-page'),
    'EscalationCentrePage',
  ),
});

/** Projects outside the strategic plan (ADR-046). */
const projectsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/projects',
  component: lazyRouteComponent(
    () => import('@/features/projects/projects-page'),
    'ProjectsPage',
  ),
});
const projectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/projects/$id',
  component: lazyRouteComponent(
    () => import('@/features/projects/project-page'),
    'ProjectPage',
  ),
});
/** A project's workstreams and tasks from one sheet. */
const projectBulkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/projects/$id/bulk',
  component: lazyRouteComponent(
    () => import('@/features/projects/project-bulk-page'),
    'ProjectBulkPage',
  ),
});
/** A project's budget lines and resource requests from one sheet. */
const projectBudgetBulkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/projects/$id/budget-bulk',
  component: lazyRouteComponent(
    () => import('@/features/projects/project-budget-bulk-page'),
    'ProjectBudgetBulkPage',
  ),
});
/** Every meeting the caller is part of (ADR-049). */
const meetingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/meetings',
  component: lazyRouteComponent(
    () => import('@/features/meetings/meetings-page'),
    'MeetingsPage',
  ),
});

/** Meetings and action items from one sheet. */
const meetingsBulkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/meetings/bulk',
  component: lazyRouteComponent(
    () => import('@/features/meetings/meetings-bulk-page'),
    'MeetingsBulkPage',
  ),
});

/** A meeting: attendees, minutes, action items (ADR-049). */
const meetingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/meetings/$id',
  component: lazyRouteComponent(
    () => import('@/features/meetings/meeting-page'),
    'MeetingPage',
  ),
});

const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/reports',
  component: lazyRouteComponent(
    () => import('@/features/reports/reports-page'),
    'ReportsPage',
  ),
});

const adminRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin',
  // The open section is in the URL, so it can be linked to.
  validateSearch: z.object({
    section: z
      .enum([
        'organisation',
        'reminders',
        'projects',
        'rules',
        'escalation',
        'cycle',
        'rights',
        'oversight',
        'versions',
        'people',
        'departments',
        'group',
        'audit',
        'licence',
      ])
      .optional()
      .catch(undefined),
  }),
  component: lazyRouteComponent(
    () => import('@/features/admin/admin-page'),
    'AdminPage',
  ),
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  signupRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  verifyEmailRoute,
  acceptInvitationRoute,
  setupRoute,
  appRoute.addChildren([
    dashboardRoute,
    oversightRoute,
    realignmentRoute,
    questionsRoute,
    groupRoute,
    strategyRoute,
    planRoute,
    bulkSetupRoute,
    initiativesRoute,
    proposeRoute,
    initiativeRoute,
    performanceRoute,
    kpiActualsRoute,
    risksRoute,
    projectsRoute,
    projectRoute,
    projectBulkRoute,
    projectBudgetBulkRoute,
    meetingsRoute,
    meetingsBulkRoute,
    meetingRoute,
    reportsRoute,
    myWorkRoute,
    alertsRoute,
    indicatorsRoute,
    indicatorsBulkRoute,
    indicatorRoute,
    myUpdatesRoute,
    reviewsRoute,
    adminRoute,
  ]),
]);

export function createAppRouter(auth: Auth) {
  return createRouter({
    routeTree,
    context: { auth },
    defaultPreload: 'intent',
    scrollRestoration: true,
  });
}

declare module '@tanstack/react-router' {
  /** A one-off message for the next page, e.g. "DIG-016 was submitted". */
  interface HistoryState {
    notice?: string;
  }
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
