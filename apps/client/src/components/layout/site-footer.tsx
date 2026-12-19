import { cn } from '@/lib/cn';

/** The company behind SIMS, shown at the foot of every page. Change it here. */
export const COMPANY = "D'egisTech";

/** The year when the app was loaded; a session does not outlive a new year. */
const YEAR = new Date().getFullYear();

/** "© 2026 D'egisTech. All rights reserved." at the bottom of a page. */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn('px-6 py-4 text-center text-xs text-ink-muted', className)}
    >
      © {YEAR} {COMPANY}. All rights reserved.
    </footer>
  );
}
