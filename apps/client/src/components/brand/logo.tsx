import { cn } from '@/lib/cn';

/**
 * The SIMS mark: three pillars rising, the strategy turning into results.
 * Navy tile with gold pillars; decorative (the wordmark carries the name).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn('size-9 shrink-0', className)}
    >
      <rect width="32" height="32" rx="8" fill="#13284a" />
      <rect
        x="7"
        y="17"
        width="4.5"
        height="8"
        rx="1.5"
        fill="#d4a849"
        opacity="0.55"
      />
      <rect
        x="13.75"
        y="12.5"
        width="4.5"
        height="12.5"
        rx="1.5"
        fill="#d4a849"
        opacity="0.8"
      />
      <rect x="20.5" y="7" width="4.5" height="18" rx="1.5" fill="#e3bd63" />
    </svg>
  );
}

/** Mark and wordmark, on the dark sidebar (default) or a light page. */
export function Brand({ dark = true }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark
        className={
          dark
            ? 'ring-1 ring-white/10 rounded-lg'
            : 'rounded-lg dark:ring-1 dark:ring-white/10'
        }
      />
      <span className="leading-tight">
        <span
          className={cn(
            'block text-[0.95rem] font-semibold tracking-wide',
            dark ? 'text-white' : 'text-ink',
          )}
        >
          SIMS
        </span>
        <span
          className={cn(
            'block text-xs',
            dark ? 'text-sidebar-muted' : 'text-ink-muted',
          )}
        >
          Strategy Execution Office
        </span>
      </span>
    </div>
  );
}
