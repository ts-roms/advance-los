'use client';

import * as React from 'react';
import { AlertDialog, Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '../utils/cn';
import { Button, type ButtonProps } from './button';

/**
 * Modal dialogs.
 *
 * Two kinds, and the distinction is the point rather than a styling detail:
 *
 * - `Dialog` is dismissible. Escape closes it, a click outside closes it, and
 *   there is a close button. Right for a form or a detail view.
 * - `ConfirmDialog` is not. It is built on Radix's `AlertDialog`, which traps
 *   focus, refuses to close on an outside click, and requires an explicit
 *   choice. Right for anything irreversible — approving a change that writes to
 *   live configuration, reversing a payment, releasing funds.
 *
 * Using the dismissible one for a destructive action is the mistake this split
 * exists to prevent: a stray click outside a dialog should never be the thing
 * that decides whether money moves.
 *
 * `'use client'` because these carry open/closed state. The rest of `libs/ui`
 * is stateless and works in a server component; these do not.
 */

// -----------------------------------------------------------------------------
// Dismissible dialog
// -----------------------------------------------------------------------------

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const OVERLAY = [
  'fixed inset-0 z-50 bg-foreground/40',
  'data-[state=open]:animate-in data-[state=open]:fade-in-0',
  'data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
].join(' ');

const PANEL = [
  'fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2',
  'flex max-h-[90dvh] flex-col gap-4 overflow-y-auto',
  'rounded-lg border border-border bg-card p-6 shadow-lg',
  'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
  'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
].join(' ');

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Hidden from view but read aloud, when the visible title is enough on screen. */
  srDescription?: string;
}

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(function DialogContent({ className, children, srDescription, ...props }, ref) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={OVERLAY} />
      <DialogPrimitive.Content ref={ref} className={cn(PANEL, className)} {...props}>
        {children}
        {srDescription ? (
          <DialogPrimitive.Description className="sr-only">
            {srDescription}
          </DialogPrimitive.Description>
        ) : null}
        <DialogPrimitive.Close
          className={cn(
            'absolute right-4 top-4 rounded-md p-1 text-muted-foreground transition-colors',
            'hover:bg-accent hover:text-accent-foreground',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          )}
        >
          <X className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 pr-8', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('text-base font-semibold tracking-tight', className)}
      {...props}
    />
  );
});

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
});

// -----------------------------------------------------------------------------
// Confirmation
// -----------------------------------------------------------------------------

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /**
   * What will actually happen. Not a restatement of the title.
   *
   * "This cannot be undone" is a warning; "this writes the change to the live
   * configuration immediately" is information somebody can decide on.
   */
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** `destructive` for anything irreversible. */
  intent?: ButtonProps['variant'];
  loading?: boolean;
  onConfirm: () => void;
  /** Extra detail between the description and the buttons — a diff, a total. */
  children?: React.ReactNode;
}

/**
 * A decision the user has to make explicitly.
 *
 * Deliberately does not close itself on confirm. The caller closes it when the
 * work has actually finished, so the dialog stays up — with its button in a
 * loading state — while the request is in flight. Closing optimistically shows
 * a success the server has not agreed to yet.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  intent = 'primary',
  loading = false,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={OVERLAY} />
        <AlertDialog.Content className={PANEL}>
          <div className="flex flex-col gap-1.5">
            <AlertDialog.Title className="text-base font-semibold tracking-tight">
              {title}
            </AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="text-sm text-muted-foreground">{description}</div>
            </AlertDialog.Description>
          </div>

          {children}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" disabled={loading}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            {/* Not wrapped in AlertDialog.Action: that closes the dialog on
                click, which would dismiss it before the request resolves. */}
            <Button variant={intent} loading={loading} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
