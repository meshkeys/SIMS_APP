import { Link } from '@tanstack/react-router';
import { segmentFrame, segmentOption } from '@/components/ui/styles';

/** Oversight of the plan, or of projects and meetings (slice 48b). */
export function ViewSwitch({ view }: { view: 'plan' | 'delivery' }) {
  const tab = segmentOption;
  return (
    <nav aria-label="What to oversee" className={segmentFrame}>
      <Link
        to="/oversight"
        search={{}}
        aria-current={view === 'plan' ? 'page' : undefined}
        className={tab(view === 'plan')}
      >
        The plan
      </Link>
      <Link
        to="/oversight"
        search={{ view: 'delivery' }}
        aria-current={view === 'delivery' ? 'page' : undefined}
        className={tab(view === 'delivery')}
      >
        Projects and meetings
      </Link>
    </nav>
  );
}
