'use client';

import * as React from 'react';
import { useAdminTemplates } from '@los/api-client';
import type { TemplateRowResponse } from '@los/api-client';
import { AdminChangeEntity, AdminChangeOperation, NotificationChannel } from '@los/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Select,
  Skeleton,
} from '@los/ui';
import { Plus } from 'lucide-react';
import { AdminPageHeader } from '../_components/page-header';
import { ProposeChange } from '../_components/propose-change';
import { RequiresPermission } from '../_components/no-access';
import { formatDateTime } from '../_lib/format';

const CHANNELS = Object.values(NotificationChannel).map((channel) => ({
  value: channel,
  label: channel.replace('_', '-').toLowerCase(),
}));

/** `{{ name }}` — the same shape the API validates against. */
const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? ''))]
    .filter(Boolean)
    .sort();
}

export default function TemplatesPage() {
  return (
    <RequiresPermission subject="notification templates" anyOf={['notification_template.manage']}>
      <Templates />
    </RequiresPermission>
  );
}

function Templates() {
  const templates = useAdminTemplates();
  const [editing, setEditing] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Notification templates"
        description="What customers actually receive. A template is versioned rather than edited — every notification records the version it was rendered from, so the old wording stays available to answer what somebody was sent."
        actions={
          <Button
            onClick={() => {
              setCreating((open) => !open);
              setEditing(null);
            }}
          >
            <Plus className="size-4" />
            New template
          </Button>
        }
      />

      {creating ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2" className="text-base">
              A new template
            </CardTitle>
          </CardHeader>
          <CardContent>
            <TemplateForm
              operation={AdminChangeOperation.CREATE}
              onDone={() => setCreating(false)}
              onCancel={() => setCreating(false)}
            />
          </CardContent>
        </Card>
      ) : null}

      {templates.isError ? (
        <Alert intent="danger" title="Could not load templates">
          {templates.error.message}
        </Alert>
      ) : null}

      {templates.isPending ? <Skeleton className="h-64 w-full" /> : null}

      <div className="flex flex-col gap-4">
        {templates.data?.items.map((template) => (
          <Card key={template.id}>
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <CardTitle as="h2" className="text-base">
                  <span className="font-mono text-sm">{template.code}</span>
                  <Badge intent="info" className="ml-2">
                    {template.channel.replace('_', '-').toLowerCase()}
                  </Badge>
                  <Badge intent="neutral" className="ml-1">
                    {template.locale}
                  </Badge>
                  <Badge intent="neutral" className="ml-1">
                    v{template.version}
                  </Badge>
                  {!template.isActive ? (
                    <Badge intent="pending" className="ml-1">
                      inactive
                    </Badge>
                  ) : null}
                </CardTitle>
                {template.subject ? (
                  <p className="mt-1 text-sm text-muted-foreground">{template.subject}</p>
                ) : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  Updated {formatDateTime(template.updatedAt)}
                  {template.history.length > 0
                    ? ` · ${template.history.length} earlier ${template.history.length === 1 ? 'version' : 'versions'}`
                    : ''}
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditing(editing === template.id ? null : template.id);
                  setCreating(false);
                }}
              >
                {editing === template.id ? 'Close' : 'Change'}
              </Button>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {editing === template.id ? (
                <TemplateForm
                  operation={AdminChangeOperation.UPDATE}
                  targetId={template.id}
                  initial={template}
                  onDone={() => setEditing(null)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">
                    {template.body}
                  </pre>
                  <div className="flex flex-wrap gap-1">
                    {template.variables.map((variable) => (
                      <Badge key={variable} intent="neutral" className="font-mono text-[0.6875rem]">
                        {`{{${variable}}}`}
                      </Badge>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function TemplateForm({
  operation,
  targetId,
  initial,
  onDone,
  onCancel,
}: {
  operation: AdminChangeOperation;
  targetId?: string;
  initial?: TemplateRowResponse;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [code, setCode] = React.useState('');
  const [channel, setChannel] = React.useState<string>(initial?.channel ?? NotificationChannel.EMAIL);
  const [locale, setLocale] = React.useState(initial?.locale ?? 'en-PH');
  const [subject, setSubject] = React.useState(initial?.subject ?? '');
  const [body, setBody] = React.useState(initial?.body ?? '');
  const [isActive, setIsActive] = React.useState(initial?.isActive ?? true);

  const creating = operation === AdminChangeOperation.CREATE;

  /**
   * Derived from the text, not typed separately.
   *
   * The API requires the declared list and the placeholders used to agree
   * exactly, in both directions. Making an administrator maintain both halves by
   * hand would mean the form's main failure mode is a mismatch it could have
   * computed itself.
   */
  const variables = React.useMemo(
    () => [...new Set([...placeholdersIn(body), ...placeholdersIn(subject)])].sort(),
    [body, subject],
  );

  return (
    <ProposeChange
      entity={AdminChangeEntity.NOTIFICATION_TEMPLATE}
      operation={operation}
      targetId={targetId}
      values={{
        ...(creating ? { code } : {}),
        channel,
        locale,
        subject: subject || null,
        body,
        variables,
        isActive,
      }}
      onFieldErrors={setErrors}
      onDone={onDone}
      onCancel={onCancel}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {creating ? (
          <FormField label="Code" htmlFor="template-code" required error={errors['code']}>
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="LOAN_APPROVED"
            />
          </FormField>
        ) : null}

        <FormField label="Channel" htmlFor="template-channel" required error={errors['channel']}>
          <Select
            options={CHANNELS}
            value={channel}
            onChange={(event) => setChannel(event.target.value)}
            disabled={!creating}
          />
        </FormField>

        <FormField label="Locale" htmlFor="template-locale" required error={errors['locale']}>
          <Input value={locale} onChange={(event) => setLocale(event.target.value)} disabled={!creating} />
        </FormField>
      </div>

      <FormField
        label="Subject"
        htmlFor="template-subject"
        required={channel === NotificationChannel.EMAIL}
        error={errors['subject']}
        description="Required for email. An email with no subject line is a deliverability problem."
      >
        <Input value={subject} onChange={(event) => setSubject(event.target.value)} />
      </FormField>

      <FormField
        label="Body"
        htmlFor="template-body"
        required
        error={errors['body']}
        description="Use {{variableName}} for anything filled in at send time."
      >
        <textarea
          id="template-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={8}
          className="w-full rounded-md border border-input bg-card px-3 py-2 font-mono text-xs shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
      </FormField>

      <div>
        <p className="text-sm font-medium">Variables</p>
        <p className="mb-2 text-xs text-muted-foreground">
          Read from the text above. The API refuses a template that uses one it does not declare.
        </p>
        <div className="flex flex-wrap gap-1">
          {variables.length === 0 ? (
            <span className="text-sm text-muted-foreground">None used.</span>
          ) : (
            variables.map((variable) => (
              <Badge key={variable} intent="neutral" className="font-mono text-[0.6875rem]">
                {`{{${variable}}}`}
              </Badge>
            ))
          )}
        </div>
        {errors['variables'] ? (
          <p className="mt-2 text-xs text-danger-text" role="alert">
            {errors['variables']}
          </p>
        ) : null}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 rounded border-input"
          checked={isActive}
          onChange={(event) => setIsActive(event.target.checked)}
        />
        Active — this is the version that gets sent
      </label>

      {!creating ? (
        <Alert intent="info" title="This creates a new version">
          The current version is retired rather than overwritten, so every notification already sent
          under it can still be reproduced exactly.
        </Alert>
      ) : null}
    </ProposeChange>
  );
}
