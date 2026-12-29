import type { GroupCompanyOverview, Health } from '@sims/contracts';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Building2 } from 'lucide-react';
import { useState } from 'react';
import { useAuth, useSession } from '@/auth/use-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { useApiQuery } from '@/lib/api/query';
import {
  formatInstantDate,
  formatMoney,
  formatPercent,
  plural,
} from '@/lib/format';
import { HEALTH_DISPLAY } from '@/lib/health';

const HEALTH_ORDER: Health[] = ['GREEN', 'AMBER', 'RED', 'UNKNOWN'];
const BAR: Record<Health, string> = {
  GREEN: 'bg-success-dot',
  AMBER: 'bg-warning-dot',
  RED: 'bg-danger',
  UNKNOWN: 'bg-border-strong',
};

/**
 * Group of companies (slice 56d, ADR-076): every company of the group side
 * by side, from its holding company. Totals only, each in its own currency;
 * Open goes into a subsidiary to see the detail.
 */
export function GroupPage() {
  const session = useSession();
  const overview = useApiQuery('getGroupOverview', {});

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Group of companies"
        title="How the group is doing"
        description="Every company side by side: the work it is delivering and its health, progress against plan, open risks and issues, and budget, each in its own currency. Each company runs its own work; open one to see the detail."
      />
      {overview.isPending ? (
        <Card>
          <div className="flex flex-col gap-3 p-5">
            <output className="sr-only">Loading…</output>
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-32" />
          </div>
        </Card>
      ) : overview.isError ? (
        <ErrorState
          error={overview.error}
          onRetry={() => void overview.refetch()}
          title="The group could not be loaded"
        />
      ) : overview.data.companies.length === 0 ? (
        <EmptyState
          icon={<Building2 />}
          title="No group yet"
          description="Once your administrator adds a subsidiary in Administration → Group of companies, every company shows here."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[60rem] text-sm">
            <caption className="sr-only">
              The companies of the group, side by side
            </caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-ink-muted">
                <th scope="col" className="px-5 py-3 font-medium">
                  Company
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Initiatives delivering
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Progress
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Risks and issues
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Budget
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Last cycle locked
                </th>
                <th scope="col" className="px-5 py-3">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {overview.data.companies.map((company) => (
                <CompanyRow
                  key={company.id}
                  company={company}
                  timeZone={session.organisation.timezone}
                  canOpen={
                    company.relation === 'SUBSIDIARY' &&
                    session.organisations.some((o) => o.id === company.id)
                  }
                />
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function CompanyRow({
  company,
  timeZone,
  canOpen,
}: {
  company: GroupCompanyOverview;
  timeZone: string;
  canOpen: boolean;
}) {
  const { switchOrganisation } = useAuth();
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const settingUp = company.status === 'ONBOARDING';
  const { initiatives, progress, risks, budget } = company;
  const counts = HEALTH_ORDER.filter((h) => initiatives.health[h] > 0);
  const healthWords = counts
    .map(
      (h) =>
        `${initiatives.health[h]} ${HEALTH_DISPLAY[h].label.toLowerCase()}`,
    )
    .join(', ');
  const behind =
    progress.verified !== null &&
    progress.planned !== null &&
    progress.planned - progress.verified >= 5;

  return (
    <tr className="border-b border-border align-top last:border-0">
      <th scope="row" className="px-5 py-4 text-left font-medium text-ink">
        {company.name}
        <span className="mt-1 block">
          {company.relation === 'PARENT' ? (
            <Badge tone="info">Holding company</Badge>
          ) : settingUp ? (
            <Badge tone="neutral">Being set up</Badge>
          ) : (
            <Badge tone="neutral">Subsidiary</Badge>
          )}
        </span>
      </th>
      <td className="px-3 py-4">
        {initiatives.active === 0 ? (
          <span className="text-ink-muted">None yet</span>
        ) : (
          <>
            <span className="font-medium text-ink">
              {plural(initiatives.active, 'initiative')}
            </span>
            <span
              aria-hidden="true"
              className="mt-2 flex h-2 w-40 overflow-hidden rounded-full bg-border"
            >
              {counts.map((h) => (
                <span
                  key={h}
                  className={BAR[h]}
                  style={{
                    width: `${(initiatives.health[h] / initiatives.active) * 100}%`,
                  }}
                />
              ))}
            </span>
            <span className="mt-1 block text-xs text-ink-muted">
              {healthWords}
            </span>
          </>
        )}
        {initiatives.onHold > 0 && (
          <span className="mt-1 block text-xs text-ink-muted">
            {initiatives.onHold} on hold
          </span>
        )}
      </td>
      <td className="px-3 py-4">
        {progress.verified === null ? (
          <span className="text-ink-muted">—</span>
        ) : (
          <>
            <span
              className={
                behind ? 'font-medium text-danger' : 'font-medium text-ink'
              }
            >
              {formatPercent(progress.verified)} verified
            </span>
            <span className="block text-xs text-ink-muted">
              {formatPercent(progress.planned)} planned by now
            </span>
          </>
        )}
      </td>
      <td className="px-3 py-4">
        <span className="text-ink">{plural(risks.open, 'open risk')}</span>
        {risks.high > 0 && (
          <span className="block text-xs font-medium text-danger">
            {risks.high} high or critical
          </span>
        )}
        <span className="block text-xs text-ink-muted">
          {plural(risks.issues, 'open issue')}
        </span>
      </td>
      <td className="px-3 py-4">
        {budget.baseline === null ? (
          <span className="text-ink-muted">—</span>
        ) : (
          <>
            <span className="text-ink">
              {formatMoney(budget.baseline, company.currency)}
            </span>
            <span className="block text-xs text-ink-muted">
              {formatMoney(budget.spent ?? 0, company.currency)} spent
            </span>
          </>
        )}
      </td>
      <td className="px-3 py-4">
        {company.lastLockedPeriod ? (
          <>
            <span className="text-ink">{company.lastLockedPeriod.name}</span>
            <span className="block text-xs text-ink-muted">
              {formatInstantDate(company.lastLockedPeriod.lockedAt, timeZone)}
            </span>
          </>
        ) : (
          <span className="text-ink-muted">None yet</span>
        )}
      </td>
      <td className="px-5 py-4 text-right">
        {canOpen && (
          <Button
            variant="secondary"
            size="sm"
            loading={opening}
            aria-label={`Open ${company.name}`}
            onClick={async () => {
              setOpening(true);
              try {
                await switchOrganisation(company.id);
                await navigate({ to: '/' });
              } finally {
                setOpening(false);
              }
            }}
          >
            Open
            <ArrowRight aria-hidden="true" />
          </Button>
        )}
      </td>
    </tr>
  );
}
