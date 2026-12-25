import type { LicenceStatus } from '@sims/contracts';
import { formatDate } from '@/lib/format';

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);
/** What the state means, in a sentence. */
export function licenceSummary(detail: LicenceStatus): string {
  const ends = detail.endsOn ? formatDate(detail.endsOn) : '';
  const readOnlyFrom = detail.readOnlyFrom
    ? formatDate(detail.readOnlyFrom)
    : '';
  switch (detail.state) {
    case 'TRIAL':
      return `Trial: ${days(detail.daysLeft ?? 0)} left. It ends on ${ends}; after that SIMS becomes read-only until a licence is installed.`;
    case 'ACTIVE':
      return detail.endsOn
        ? `Licensed until ${ends}.`
        : 'Licensed, with no end date.';
    case 'ENDING_SOON':
      return detail.daysLeft === 0
        ? `The licence ends today. Install the renewed licence to keep working without a break.`
        : `The licence ends on ${ends}, in ${days(detail.daysLeft ?? 0)}. Install the renewed licence before then.`;
    case 'GRACE':
      return `The licence ended on ${ends}. Everything keeps working until ${readOnlyFrom}, when SIMS becomes read-only.`;
    case 'LOCKED':
      return detail.trial
        ? `The trial ended on ${ends}. SIMS is read-only: everything can be seen, nothing can be changed, until a licence is installed.`
        : `The licence ended on ${ends}. SIMS is read-only: everything can be seen, nothing can be changed, until a new licence is installed.`;
  }
}
