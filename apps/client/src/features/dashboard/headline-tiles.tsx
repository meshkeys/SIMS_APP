import type { Dashboard, Health } from '@sims/contracts';
import { Link } from '@tanstack/react-router';
import {
  CircleCheck,
  CircleHelp,
  Clock,
  FileClock,
  Layers,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { formatPercent, plural } from '@/lib/format';

/** One row of tiles on wide screens, however many there are. */
const COLUMNS: Record<number, string> = {
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-3 xl:grid-cols-5',
  6: 'lg:grid-cols-3 xl:grid-cols-6',
};

/** The headline numbers. Each tile opens the register filtered to it. */
export function HeadlineTiles({
  tiles,
  pillarCount,
}: {
  tiles: Dashboard['tiles'];
  pillarCount: number;
}) {
  const count =
    4 +
    (tiles.updatesOutstanding !== null ? 1 : 0) +
    (tiles.unknown > 0 ? 1 : 0);
  const share = (n: number) =>
    tiles.active ? formatPercent((n / tiles.active) * 100, 1) : '—';
  return (
    <section aria-label="Headline figures">
      <ul
        className={cn(
          'grid grid-cols-2 gap-4',
          COLUMNS[count] ?? 'lg:grid-cols-4',
        )}
      >
        <Tile
          label="Total initiatives"
          icon={Layers}
          tint="bg-primary-soft text-primary"
          value={tiles.active}
          note={`Across ${plural(pillarCount, 'strategic pillar')}`}
          to="/initiatives"
        />
        <Tile
          label="On track"
          icon={CircleCheck}
          tint="bg-success-soft text-success"
          value={tiles.onTrack}
          note={`${share(tiles.onTrack)} of portfolio`}
          to="/initiatives"
          health="GREEN"
        />
        <Tile
          label="At risk"
          icon={TriangleAlert}
          tint="bg-warning-soft text-warning"
          value={tiles.atRisk}
          note="Management attention"
          to="/initiatives"
          health="AMBER"
        />
        <Tile
          label="Delayed"
          icon={Clock}
          tint="bg-danger-soft text-danger"
          value={tiles.delayed}
          note="Escalation required"
          to="/initiatives"
          health="RED"
        />
        {tiles.updatesOutstanding !== null && (
          <Tile
            label="Updates outstanding"
            icon={FileClock}
            tint="bg-primary-soft text-primary"
            value={tiles.updatesOutstanding}
            note="Due in this cycle"
            to="/my-updates"
            className="col-span-2 lg:col-span-1"
          />
        )}
        {tiles.unknown > 0 && (
          <Tile
            label="Status unknown"
            icon={CircleHelp}
            tint="bg-neutral-soft text-neutral"
            value={tiles.unknown}
            note="No verified update last cycle"
            to="/initiatives"
            health="UNKNOWN"
          />
        )}
      </ul>
    </section>
  );
}

function Tile({
  label,
  value,
  note,
  icon: Icon,
  tint,
  to,
  health,
  className,
}: {
  label: string;
  value: number;
  note: ReactNode;
  icon: LucideIcon;
  tint: string;
  to: string;
  health?: Health;
  className?: string;
}) {
  return (
    <li className={className}>
      <Link
        to={to}
        search={health ? { health } : undefined}
        className="group block h-full rounded-card border border-border bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md"
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-medium text-ink-muted">{label}</p>
          <span
            aria-hidden="true"
            className={cn(
              'flex size-9 items-center justify-center rounded-lg',
              tint,
            )}
          >
            <Icon className="size-4.5" />
          </span>
        </div>
        <p className="tabular mt-1 text-4xl font-semibold tracking-tight text-ink">
          {value}
        </p>
        <p className="mt-1.5 text-sm text-ink-muted">{note}</p>
      </Link>
    </li>
  );
}
