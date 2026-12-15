'use client';

import * as React from 'react';
import Link from 'next/link';
import type { VariantProps } from 'class-variance-authority';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * A link that looks like a Button. Use it for anything that only takes the user to another
 * admin page, so right-click → Open in new tab, Cmd/Ctrl-click and middle-click work —
 * a <Button onClick={() => router.push(…)}> allows none of them.
 */
export const ButtonLink = React.forwardRef<
  HTMLAnchorElement,
  React.ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>
>(({ className, variant = 'default', size = 'default', ...props }, ref) => (
  <Link ref={ref} data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />
));
ButtonLink.displayName = 'ButtonLink';

/**
 * onClick for a link on a page with unsaved changes: a plain click goes through `guard` (which asks
 * before leaving); Cmd/Ctrl/Shift/middle clicks open a new tab as usual and leave this page alone.
 */
export function guardedLinkClick(guard: (go: () => void) => void, go: () => void) {
  return (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    guard(go);
  };
}
