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
import type { ComponentProps, ReactNode } from 'react';
import { StatTileBody } from '@/components/ui/stat-tile';
import { statTileLink } from '@/components/ui/styles';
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
          tint="primary"
          value={tiles.active}
          note={`Across ${plural(pillarCount, 'strategic pillar')}`}
          to="/initiatives"
        />
        <Tile
          label="On track"
          icon={CircleCheck}
          tint="success"
          value={tiles.onTrack}
          note={`${share(tiles.onTrack)} of portfolio`}
          to="/initiatives"
          health="GREEN"
        />
        <Tile
          label="At risk"
          icon={TriangleAlert}
          tint="warning"
          value={tiles.atRisk}
          note="Management attention"
          to="/initiatives"
          health="AMBER"
        />
        <Tile
          label="Delayed"
          icon={Clock}
          tint="danger"
          value={tiles.delayed}
          note="Escalation required"
          to="/initiatives"
          health="RED"
        />
        {tiles.updatesOutstanding !== null && (
          <Tile
            label="Updates outstanding"
            icon={FileClock}
            tint="primary"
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
            tint="neutral"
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
  icon,
  tint,
  to,
  health,
  className,
}: {
  label: string;
  value: number;
  note: ReactNode;
  icon: LucideIcon;
  tint: ComponentProps<typeof StatTileBody>['tint'];
  to: string;
  health?: Health;
  className?: string;
}) {
  return (
    <li className={className}>
      <Link
        to={to}
        search={health ? { health } : undefined}
        className={statTileLink}
      >
        <StatTileBody
          label={label}
          value={value}
          note={note}
          icon={icon}
          tint={tint}
        />
      </Link>
    </li>
  );
}
