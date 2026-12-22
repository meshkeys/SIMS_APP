import { type ProjectSettings, ROLE_LABELS, type Role } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';

/** Every role, in the order people think of them. */
const ROLES: Role[] = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
  'BOARD',
  'EXECUTIVE_SPONSOR',
  'INITIATIVE_OWNER',
  'TASK_OWNER',
  'INTERNAL_AUDIT',
];

/** Who may create projects (ADR-047). */
export function ProjectSettingsSection() {
  const settings = useApiQuery('getProjectSettings', {});
  if (settings.isPending) {
    return (
      <>
        <output className="sr-only">Loading the project settings…</output>
        <Skeleton className="h-80" />
      </>
    );
  }
  if (settings.isError) {
    return (
      <Card>
        <ErrorState
          error={settings.error}
          onRetry={() => void settings.refetch()}
        />
      </Card>
    );
  }
  return <CreatorsForm settings={settings.data} />;
}

function CreatorsForm({ settings }: { settings: ProjectSettings }) {
  const queryClient = useQueryClient();
  const [ticked, setTicked] = useState<Set<Role>>(
    () => new Set(settings.creatorRoles),
  );
  const [saved, setSaved] = useState(false);
  const save = useApiMutation('updateProjectSettings', {
    onSuccess: async (updated) => {
      queryClient.setQueryData(apiKey('getProjectSettings', {}), updated);
      await queryClient.invalidateQueries({ queryKey: ['listProjects'] });
      setSaved(true);
    },
  });
  const always = new Set(settings.alwaysAllowed);
  const current = new Set(settings.creatorRoles);
  const dirty =
    ticked.size !== current.size ||
    [...ticked].some((role) => !current.has(role));

  const toggle = (role: Role, on: boolean) => {
    setSaved(false);
    save.reset();
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(role);
      else next.delete(role);
      return next;
    });
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({
      body: { creatorRoles: ROLES.filter((role) => ticked.has(role)) },
    });
  };

  return (
    <Card aria-labelledby="project-creators">
      <CardHeader
        titleId="project-creators"
        title="Who can create projects"
        description="Tick the roles that may start a project. Whoever creates one owns it unless they name an owner. The Strategy Office sees every project as soon as it is created."
      />
      <CardBody>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <fieldset>
            <legend className="sr-only">Roles that may create projects</legend>
            <ul className="grid gap-2 sm:grid-cols-2">
              {ROLES.map((role) => {
                const fixed = always.has(role);
                return (
                  <li key={role}>
                    <label className="flex items-start gap-3 rounded-md border border-border px-3 py-2.5 text-sm text-ink has-[:checked]:border-primary/40 has-[:checked]:bg-primary-soft/50">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4"
                        checked={fixed || ticked.has(role)}
                        disabled={fixed || save.isPending}
                        onChange={(e) => toggle(role, e.target.checked)}
                      />
                      <span>
                        <span className="font-medium">{ROLE_LABELS[role]}</span>
                        {fixed && (
                          <span className="block text-xs text-ink-muted">
                            Always allowed
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
          {save.error && (
            <Alert tone="danger">{errorMessage(save.error)}</Alert>
          )}
          {saved && !dirty && (
            <Alert tone="success">
              Saved. The change applies straight away.
            </Alert>
          )}
          <div>
            <Button type="submit" disabled={!dirty} loading={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
