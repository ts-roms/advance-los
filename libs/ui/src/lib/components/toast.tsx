'use client';

import { Toaster as Sonner, toast } from 'sonner';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';

/**
 * Transient confirmation.
 *
 * A toast answers one question: *did the thing I just asked for happen?* It is
 * the right tool when the answer arrives after the surface that asked has gone —
 * a row action, a dialog that closed, a background save.
 *
 * It is the wrong tool for anything the user must act on. A toast disappears,
 * is easy to miss, and is not announced twice. Validation errors belong beside
 * the field, and a failure somebody has to resolve belongs in an `Alert` that
 * stays on screen. The rule of thumb: if missing the message would leave
 * somebody stuck, it is not a toast.
 *
 * Durations are deliberately asymmetric — a success can be glanced at, a
 * failure needs long enough to read and remember.
 */

export interface ToasterProps {
  position?: 'top-right' | 'top-center' | 'bottom-right' | 'bottom-center';
}

/**
 * Mount once, in the application shell.
 *
 * Colours come from the design tokens rather than sonner's own theme, so a
 * toast cannot disagree with the `Alert` shown two inches above it.
 */
export function Toaster({ position = 'bottom-right' }: ToasterProps = {}) {
  return (
    <Sonner
      position={position}
      // `richColors` is off: it applies sonner's palette, which is not this
      // product's. The intents below carry the meaning instead.
      icons={{
        success: <CheckCircle2 className="size-4 text-success" />,
        info: <Info className="size-4 text-info" />,
        warning: <TriangleAlert className="size-4 text-warning" />,
        error: <AlertCircle className="size-4 text-danger" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            'group flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-sm text-foreground shadow-lg',
          title: 'font-medium',
          description: 'text-muted-foreground',
          actionButton:
            'rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground',
          cancelButton:
            'rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground',
        },
      }}
    />
  );
}

const SHORT = 4_000;
/** Long enough to read a reference number and decide what to do about it. */
const LONG = 8_000;

/**
 * The toast API, narrowed.
 *
 * Sonner's own surface is larger than this and includes a `promise` helper that
 * shows a loading toast for the duration of a request. That is deliberately not
 * re-exported: a pending financial operation belongs in a disabled button and a
 * spinner the user cannot look away from, not in a corner notification that can
 * be scrolled past.
 */
export const notify = {
  success(message: string, description?: string) {
    return toast.success(message, { description, duration: SHORT });
  },
  info(message: string, description?: string) {
    return toast.info(message, { description, duration: SHORT });
  },
  warning(message: string, description?: string) {
    return toast.warning(message, { description, duration: LONG });
  },
  error(message: string, description?: string) {
    return toast.error(message, { description, duration: LONG });
  },
  dismiss(id?: string | number) {
    toast.dismiss(id);
  },
};
