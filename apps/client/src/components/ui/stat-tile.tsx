import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Tints for a tile's icon chip, by what the figure is about. */
const TILE_TINTS = {
  primary: 'bg-primary-soft text-primary',
  impact: 'bg-gold/15 text-impact-text',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-neutral-soft text-neutral',
} as const;

/**
 * The inside of a headline figure: label, icon chip, big number, note.
 * The caller supplies the frame (a link or a plain card).
 */
export function StatTileBody({
  label,
  value,
  note,
  noteClassName,
  icon: Icon,
  tint,
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
  noteClassName?: string;
  icon: LucideIcon;
  tint: keyof typeof TILE_TINTS;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-ink-muted">{label}</p>
        <span
          aria-hidden="true"
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg',
            TILE_TINTS[tint],
          )}
        >
          <Icon className="size-4.5" />
        </span>
      </div>
      <p className="tabular mt-1 text-4xl font-semibold tracking-tight text-ink">
        {value}
      </p>
      <p className={cn('mt-1.5 text-sm text-ink-muted', noteClassName)}>
        {note}
      </p>
    </>
  );
}
