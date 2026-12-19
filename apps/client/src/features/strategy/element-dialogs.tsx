import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ElementDetail,
  type PipelineInitiative,
  type UpdateElementInput,
  updateElementSchema,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { PeoplePicker } from '@/components/ui/people-picker';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation } from '@/lib/api/query';

type FormInput = z.input<typeof updateElementSchema>;

/** The map and every open element panel show the change straight away. */
function useRefreshStrategy() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: apiKey('getCurrentStrategyMap'),
      }),
      queryClient.invalidateQueries({ queryKey: apiKey('getElement') }),
    ]);
}

/** Rename a pillar, objective or other element, or change its owner. */
export function EditElementDialog({
  element,
  onClose,
}: {
  element: ElementDetail;
  onClose: () => void;
}) {
  const refresh = useRefreshStrategy();
  const [ownerId, setOwnerId] = useState<string | null>(
    element.owner?.membershipId ?? null,
  );
  const label = element.level.label.toLowerCase();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormInput, unknown, UpdateElementInput>({
    resolver: zodResolver(updateElementSchema),
    defaultValues: {
      title: element.title,
      code: element.code,
      description: element.description ?? '',
    },
  });

  const update = useApiMutation('updateElement', {
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });

  const onSubmit = handleSubmit((input) =>
    update.mutate({
      params: { id: element.id },
      body: { ...input, ownerId },
    }),
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Edit ${label}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="edit-element-form"
            loading={update.isPending}
          >
            Save changes
          </Button>
        </>
      }
    >
      <form
        id="edit-element-form"
        noValidate
        onSubmit={onSubmit}
        className="flex flex-col gap-4"
      >
        {update.error && (
          <Alert tone="danger">{errorMessage(update.error)}</Alert>
        )}
        <Field label="Title" error={errors.title?.message} required>
          {(control) => <Input {...control} {...register('title')} />}
        </Field>
        <Field label="Code" error={errors.code?.message} required>
          {(control) => (
            <Input
              {...control}
              className="w-40 font-mono"
              {...register('code')}
            />
          )}
        </Field>
        <Field label="Description" error={errors.description?.message}>
          {(control) => (
            <Textarea {...control} rows={3} {...register('description')} />
          )}
        </Field>
        <PeoplePicker
          label="Owner"
          value={ownerId}
          onChange={setOwnerId}
          initialPerson={element.owner}
        />
      </form>
    </Dialog>
  );
}

/**
 * Delete an element. The server refuses while anything hangs off it
 * (sub-items, KPIs, linked initiatives) and says what, which is shown here.
 */
export function DeleteElementDialog({
  element,
  onClose,
}: {
  element: ElementDetail;
  onClose: () => void;
}) {
  const refresh = useRefreshStrategy();
  const navigate = useNavigate();
  const label = element.level.label.toLowerCase();
  const remove = useApiMutation('deleteElement', {
    onSuccess: async () => {
      onClose();
      await navigate({ to: '/strategy', search: {}, resetScroll: false });
      await refresh();
    },
  });
  const linked =
    element.children.length +
    element.kpis.length +
    element.contributors.length +
    element.pipeline.length +
    element.hiddenContributors;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Delete this ${label}?`}
      description={`${element.code} · ${element.title} will be removed from the strategy map.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: element.id } })}
          >
            Delete {label}
          </Button>
        </>
      }
    >
      {remove.error ? (
        <Alert tone="danger">{errorMessage(remove.error)}</Alert>
      ) : linked > 0 ? (
        <Alert tone="warning">
          Something is still linked to it. Delete or move what is under it, its
          KPIs and its initiatives first, or the delete will be refused.
        </Alert>
      ) : (
        <p className="text-sm text-ink-muted">
          The deletion is recorded in the audit trail.
        </p>
      )}
    </Dialog>
  );
}

/** Delete a draft initiative (proposals and later are cancelled instead). */
export function DeleteDraftDialog({
  initiative,
  onClose,
}: {
  initiative: PipelineInitiative;
  onClose: () => void;
}) {
  const refresh = useRefreshStrategy();
  const queryClient = useQueryClient();
  const remove = useApiMutation('deleteInitiative', {
    onSuccess: async () => {
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: apiKey('listInitiatives') }),
      ]);
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Delete this draft initiative?"
      description={`${initiative.code} · ${initiative.title}, with its milestones and tasks, will be deleted.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate({ params: { id: initiative.initiativeId } })
            }
          >
            Delete draft
          </Button>
        </>
      }
    >
      {remove.error ? (
        <Alert tone="danger">{errorMessage(remove.error)}</Alert>
      ) : (
        <p className="text-sm text-ink-muted">
          Only drafts can be deleted. Initiatives that were submitted are
          cancelled from their own page instead, so their history is kept.
        </p>
      )}
    </Dialog>
  );
}
