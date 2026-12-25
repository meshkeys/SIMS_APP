import { LICENCE_ADMIN_ROLES } from '@sims/contracts';
import { Link, useRouterState } from '@tanstack/react-router';
import { Info, Lock, TriangleAlert } from 'lucide-react';
import { useSession } from '@/auth/use-auth';
import { hasAnyRole } from '@/lib/access';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { licenceSummary } from '@/lib/licence';

const TONES = {
  info: { box: 'border-primary-soft bg-primary-soft text-primary', Icon: Info },
  warning: {
    box: 'border-warning-soft bg-warning-soft text-warning',
    Icon: TriangleAlert,
  },
  danger: { box: 'border-danger-soft bg-danger-soft text-danger', Icon: Lock },
} as const;

/**
 * The licence's notice at the top of every page (ADR-068). System
 * administrators hear about the trial and a coming end date; everyone is
 * told once the licence has ended, and when SIMS is read-only.
 */
export function LicenceNotice() {
  const session = useSession();
  // Not on the Licence section itself, which says the same.
  const onLicencePage = useRouterState({
    select: (s) =>
      s.location.pathname === '/admin' &&
      (s.location.search as { section?: string }).section === 'licence',
  });
  const status = useApiQuery('getLicenceStatus', {}, { staleTime: 5 * 60_000 });
  if (!status.data) return null;
  const { state } = status.data;
  const admin = hasAnyRole(session, LICENCE_ADMIN_ROLES);
  if (state === 'ACTIVE' || onLicencePage) return null;
  if ((state === 'TRIAL' || state === 'ENDING_SOON') && !admin) return null;

  const tone =
    state === 'LOCKED' ? 'danger' : state === 'TRIAL' ? 'info' : 'warning';
  const { box, Icon } = TONES[tone];
  return (
    <div
      role={state === 'LOCKED' ? 'alert' : 'status'}
      className={cn(
        'mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-4 py-3 text-sm',
        box,
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">{licenceSummary(status.data)}</p>
      {admin ? (
        <Link
          to="/admin"
          search={{ section: 'licence' }}
          className="font-medium underline underline-offset-2"
        >
          {state === 'TRIAL' ? 'Install a licence' : 'Licence'}
        </Link>
      ) : (
        <span>Ask your system administrator to install a new licence.</span>
      )}
    </div>
  );
}
