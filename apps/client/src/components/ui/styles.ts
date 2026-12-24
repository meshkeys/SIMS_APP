import { cva } from 'class-variance-authority';

/** A select styled for the navy banner (HeroBanner). */
export const heroSelect =
  'w-auto border-white/15 bg-white/10 text-white [&>option]:text-ink';

/** The card frame for a headline tile that is not a link (StatTileBody). */
export const statTileFrame =
  'h-full rounded-card border border-border bg-surface p-5 shadow-card';

/** The frame for a headline tile that opens a page. */
export const statTileLink =
  'block h-full rounded-card border border-border bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md';

/** Button looks, shared by Button, BackLink and links styled as buttons. */
export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:bg-primary-hover',
        secondary:
          'border border-border-strong bg-surface text-ink hover:bg-surface-muted',
        ghost: 'text-ink hover:bg-neutral-soft',
        danger: 'bg-danger text-on-danger hover:bg-danger/90',
        link: 'h-auto px-0 text-primary underline underline-offset-4 hover:no-underline',
      },
      size: {
        sm: 'h-8 px-3 text-sm',
        md: 'h-10 px-4 text-sm',
        lg: 'h-11 px-5 text-base',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

/** One option of a segmented switch (Segmented, and link versions of it). */
export const segmentOption = (active: boolean) =>
  active
    ? 'rounded px-3.5 py-1.5 text-sm font-medium bg-sidebar text-white dark:bg-sidebar-active'
    : 'rounded px-3.5 py-1.5 text-sm font-medium text-ink-muted hover:bg-surface-muted hover:text-ink';

/** The frame around a segmented switch. */
export const segmentFrame =
  'inline-flex w-fit flex-wrap gap-1 rounded-md border border-border bg-surface p-1';
