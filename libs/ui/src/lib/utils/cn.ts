import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merges class names, resolving Tailwind conflicts in favour of the last value.
 *
 * `clsx` alone would emit `px-2 px-4` and leave the winner to CSS source order —
 * which, once classes arrive from a component default and a caller override,
 * is effectively arbitrary. `twMerge` understands that `px-2` and `px-4` occupy
 * the same slot and keeps only the later one, so a caller can always override a
 * component's styling by passing `className`.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
