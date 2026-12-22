import { Link } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
import { useUnreadAlerts } from '@/lib/use-unread-alerts';
import { cn } from '@/lib/cn';

/** The bell: opens Alerts, with the unread count. */
export function AlertsBell({ onNavigate }: { onNavigate?: () => void }) {
  const unread = useUnreadAlerts();
  return (
    <Link
      to="/alerts"
      onClick={onNavigate}
      aria-label={unread > 0 ? `Alerts: ${unread} unread` : 'Alerts'}
      className="relative flex size-9 shrink-0 items-center justify-center rounded-md text-sidebar-text transition-colors hover:bg-sidebar-hover hover:text-white focus-visible:outline-sidebar-text"
    >
      <Bell aria-hidden="true" className="size-5" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[0.625rem] font-semibold text-sidebar',
          )}
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
