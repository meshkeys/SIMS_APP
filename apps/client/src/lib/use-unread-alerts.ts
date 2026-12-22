import { useApiQuery } from '@/lib/api/query';

/** How many alerts are unread, checked every minute (slice 49b). */
export function useUnreadAlerts(): number {
  const count = useApiQuery(
    'countAlerts',
    {},
    { refetchInterval: 60_000, refetchOnWindowFocus: true },
  );
  return count.data?.unread ?? 0;
}
