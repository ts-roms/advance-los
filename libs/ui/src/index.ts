// Utilities
export * from './lib/utils/cn';

// Primitives
export * from './lib/components/button';
export * from './lib/components/card';
export * from './lib/components/input';
export * from './lib/components/select';
export * from './lib/components/table';
export * from './lib/components/feedback';
export * from './lib/components/dialog';
export * from './lib/components/tabs';
export * from './lib/components/toast';

// Composed
export * from './lib/components/data-table';

/*
 * `form` also exports `FormField`, and so does `input`.
 *
 * They are different things: the one in `input` takes its error as a prop and
 * suits a screen holding its own state; this one reads the error from a Zod
 * schema through React Hook Form. Both are wanted, so the schema-driven one is
 * re-exported under a distinct name rather than shadowing the other — an
 * ambiguous star re-export is a compile error, and silently winning would be
 * worse than one.
 */
export {
  Form,
  FormField as SchemaFormField,
  applyServerErrors,
  useForm,
  useFormContext,
  zodResolver,
  type FormProps,
  type FormFieldProps as SchemaFormFieldProps,
  type UseFormReturn,
} from './lib/components/form';

// Domain components
export * from './lib/components/money-display';
export * from './lib/components/status-badge';
export * from './lib/components/stepper';
