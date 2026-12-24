import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { segmentFrame, segmentOption } from './styles';

/**
 * A switch between a few views of the same list (Watching / Archived,
 * Your meetings / All meetings). One look across the app; each option is a
 * pressed-or-not button, so screen readers say which is on.
 */
export function Segmented<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  /** Read by screen readers, e.g. "Show indicators". */
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <fieldset className={cn(segmentFrame, className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={segmentOption(option.value === value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}
