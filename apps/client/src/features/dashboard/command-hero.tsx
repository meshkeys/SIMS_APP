import type { Dashboard } from '@sims/contracts';
import { type ReactNode, useState } from 'react';
import { HeroBanner } from '@/components/ui/hero-banner';
import { cn } from '@/lib/cn';
import { formatPercent, greeting } from '@/lib/format';

/**
 * The top of the Command Centre: who and what we are looking at, the view
 * picker, and the whole portfolio in one bar (on track, at risk, delayed,
 * unknown). Every figure is also written out, so colour is never alone.
 */
export function CommandHero({
  name,
  timeZone,
  context,
  title,
  documentTitle,
  actions,
  tiles,
}: {
  name: string;
  timeZone: string;
  context: ReactNode;
  title: string;
  documentTitle: string;
  actions: ReactNode;
  tiles: Dashboard['tiles'];
}) {
  const [now] = useState(() => new Date());
  const firstName = name.trim().split(/\s+/)[0] ?? name;
  const segments = [
    { label: 'On track', value: tiles.onTrack, fill: 'bg-success-dot' },
    { label: 'At risk', value: tiles.atRisk, fill: 'bg-warning-dot' },
    { label: 'Delayed', value: tiles.delayed, fill: 'bg-danger-dot' },
    { label: 'Unknown', value: tiles.unknown, fill: 'bg-neutral-dot' },
  ];
  const total = segments.reduce((sum, s) => sum + s.value, 0);

  return (
    <HeroBanner
      context={context}
      kicker={`${greeting(now, timeZone)}, ${firstName}`}
      title={title}
      documentTitle={documentTitle}
      actions={actions}
    >
      {total > 0 && (
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-sidebar-muted uppercase">
            Portfolio health · {total} active initiatives
          </p>
          <div
            aria-hidden="true"
            className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full"
          >
            {segments
              .filter((s) => s.value > 0)
              .map((s) => (
                <span
                  key={s.label}
                  className={cn(
                    'h-full first:rounded-l-full last:rounded-r-full',
                    s.fill,
                  )}
                  style={{ width: `${(s.value / total) * 100}%` }}
                />
              ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {segments
              .filter((s) => s.value > 0 || s.label !== 'Unknown')
              .map((s) => (
                <li key={s.label} className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn('size-2 rounded-full', s.fill)}
                  />
                  <span className="text-sidebar-text">{s.label}</span>
                  <span className="tabular font-semibold text-white">
                    {s.value}
                  </span>
                  <span className="tabular text-sidebar-muted">
                    {formatPercent((s.value / total) * 100)}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </HeroBanner>
  );
}
