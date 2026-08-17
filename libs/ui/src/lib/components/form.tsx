'use client';

import * as React from 'react';
import {
  Controller,
  FormProvider,
  useFormContext,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';
import { Label } from './input';
import { cn } from '../utils/cn';

/**
 * Forms, on React Hook Form and Zod.
 *
 * The existing `FormField` composes a label, a control, a description and an
 * error into one accessible unit, and does it well — but it takes the error as a
 * prop, which means every screen holds its own `useState` per field and its own
 * idea of when to show a message. That is how two forms in one product end up
 * validating differently.
 *
 * This binds the same presentation to a schema instead. A Zod schema is the
 * single statement of what is valid; React Hook Form owns the values, the
 * touched state and the errors; `FormField` renders whatever the resolver says.
 * Server-side field errors land in the same place through `setError`, so a
 * rejection from the API is indistinguishable from a local one to the person
 * reading it.
 *
 * The wiring that matters is `aria-invalid` and `aria-describedby`: an error
 * rendered as loose red text is never announced, and a form that cannot be
 * completed by a screen-reader user is not usable, whatever it looks like.
 */

export { useForm, useFormContext, type UseFormReturn } from 'react-hook-form';
export { zodResolver } from '@hookform/resolvers/zod';

export interface FormProps<TValues extends FieldValues>
  extends Omit<React.FormHTMLAttributes<HTMLFormElement>, 'onSubmit'> {
  form: UseFormReturn<TValues>;
  onSubmit: (values: TValues) => void | Promise<void>;
}

export function Form<TValues extends FieldValues>({
  form,
  onSubmit,
  className,
  children,
  ...props
}: FormProps<TValues>) {
  return (
    <FormProvider {...form}>
      <form
        // `noValidate` hands validation entirely to Zod. Leaving the browser's
        // own on top produces two different messages for one mistake, in two
        // different places, one of which cannot be styled or translated.
        noValidate
        onSubmit={form.handleSubmit(onSubmit)}
        className={cn('flex flex-col gap-4', className)}
        {...props}
      >
        {children}
      </form>
    </FormProvider>
  );
}

export interface FormFieldProps<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
> {
  name: TName;
  label: string;
  /** Guidance shown before the user makes a mistake, not after. */
  description?: string;
  required?: boolean;
  className?: string;
  /**
   * Returns the control. Typed as an element rather than a node because the id
   * and aria wiring is applied by cloning it — a string or a fragment would
   * silently receive none of it and produce a field that looks wired and is not.
   */
  children: (field: ControllerRenderProps<TValues, TName>) => React.ReactElement;
}

/**
 * One field: label, control, description and error, wired together.
 *
 * The control is a render prop rather than a cloned child. Cloning guesses at
 * which props a component accepts and silently does nothing when it guesses
 * wrong — which is exactly what happens with a `Select` whose value is not a
 * string, or a control that takes `onValueChange` instead of `onChange`.
 */
export function FormField<TValues extends FieldValues, TName extends FieldPath<TValues>>({
  name,
  label,
  description,
  required,
  className,
  children,
}: FormFieldProps<TValues, TName>) {
  const form = useFormContext<TValues>();
  const error = form.formState.errors[name];
  const message = typeof error?.message === 'string' ? error.message : undefined;

  const id = `field-${String(name)}`;
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = message ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id} required={required}>
        {label}
      </Label>

      <Controller
        name={name}
        control={form.control}
        render={({ field }) =>
          // Cloned so the caller writes `<Input {...field} />` and gets the id
          // and aria wiring without repeating it — the part of an accessible
          // form that is most often forgotten.
          React.cloneElement(children(field) as React.ReactElement<Record<string, unknown>>, {
            id,
            'aria-describedby': describedBy,
            'aria-invalid': message ? true : undefined,
            invalid: message ? true : undefined,
          })
        }
      />

      {description ? (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      ) : null}

      {message ? (
        // `role="alert"` so it is announced when it appears, not only when the
        // field is next focused.
        <p id={errorId} role="alert" className="text-xs text-danger-text">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Applies server-side field errors to a form.
 *
 * The API returns `{ field, code, message }` per invalid field, and
 * `RequestError.fieldErrors()` reshapes that into a map. This puts each one
 * where the user is looking. Anything whose field name has no matching input —
 * a cross-field rule, a conflict — is returned so the caller can show it as a
 * banner rather than dropping it silently.
 */
export function applyServerErrors<TValues extends FieldValues>(
  form: UseFormReturn<TValues>,
  errors: Record<string, string>,
): string[] {
  const unmatched: string[] = [];
  const known = new Set(Object.keys(form.getValues()));

  for (const [field, message] of Object.entries(errors)) {
    if (known.has(field)) {
      form.setError(field as FieldPath<TValues>, { type: 'server', message });
    } else {
      unmatched.push(message);
    }
  }

  return unmatched;
}
