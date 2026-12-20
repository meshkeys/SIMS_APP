import type { InitiativeReview } from '@sims/contracts';
import { useSession } from '@/auth/use-auth';
import { Badge } from '@/components/ui/badge';
import { formatInstantDate } from '@/lib/format';

/**
 * Amber "To be reviewed" until the Strategy Office or MD/CEO reviews an
 * initiative, then green "Reviewed". There is no approval step: work goes
 * ahead either way.
 */
export function ReviewBadge({
  review,
  compact = false,
}: {
  review: InitiativeReview;
  /** Short words for tight rows. */
  compact?: boolean;
}) {
  const session = useSession();
  if (!review) {
    return (
      <Badge
        tone="warning"
        dot
        title="Not reviewed by the Strategy Office yet. Work goes ahead meanwhile."
      >
        {compact ? 'To review' : 'To be reviewed'}
      </Badge>
    );
  }
  const when = formatInstantDate(
    review.reviewedAt,
    session.organisation.timezone,
  );
  return (
    <Badge
      tone="success"
      dot
      title={`Reviewed${review.reviewedBy ? ` by ${review.reviewedBy.name}` : ''} on ${when}`}
    >
      Reviewed
    </Badge>
  );
}
