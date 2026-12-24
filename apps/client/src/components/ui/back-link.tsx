import {
  Link,
  type LinkComponentProps,
  type RegisteredRouter,
} from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { buttonVariants } from './styles';

/**
 * The way back to the page above: a small button with an arrow, always
 * worded "Back to …", above the page title. Takes the same props as Link.
 */
export function BackLink<const TTo extends string | undefined = undefined>({
  children,
  className,
  ...props
}: LinkComponentProps<'a', RegisteredRouter, string, TTo> & {
  children: ReactNode;
}) {
  return (
    <Link
      {...(props as LinkComponentProps)}
      className={cn(
        buttonVariants({ variant: 'secondary', size: 'sm' }),
        'w-fit',
        className,
      )}
    >
      <ArrowLeft aria-hidden="true" />
      {children}
    </Link>
  );
}
