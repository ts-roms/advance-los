import * as React from 'react';

/**
 * The heading every administration screen starts with.
 *
 * The description is not decoration. Each of these screens changes something
 * that decides who can approve a loan or release money, and one line saying so
 * is the difference between an administrator who knows the change needs a second
 * person and one who finds out later.
 */
export function AdminPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
