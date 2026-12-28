import { Eye } from 'lucide-react';
import { useAuth, useSession } from '@/auth/use-auth';

/**
 * Shown on every page while someone looks into a subsidiary from its group
 * (ADR-069, ADR-070): they can see, comment and ask, but not change
 * anything, and can go back.
 */
export function GroupViewNotice() {
  const session = useSession();
  const { switchOrganisation } = useAuth();
  if (!session.membership.groupView) return null;
  const home = session.organisations.find((o) => !o.groupView);
  return (
    <output className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-primary-soft bg-primary-soft px-4 py-3 text-sm text-primary">
      <Eye aria-hidden="true" className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">
        You are viewing {session.organisation.name} from the group. You can look
        at everything your group role allows, comment on monthly updates and ask
        questions, but not change anything else here.
      </p>
      {home && (
        <button
          type="button"
          onClick={() => void switchOrganisation(home.id)}
          className="font-medium underline underline-offset-2"
        >
          Back to {home.name}
        </button>
      )}
    </output>
  );
}
