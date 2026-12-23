import {
  type CreateIndicatorInput,
  INDICATOR_CATEGORIES,
  INDICATOR_CATEGORY_LABELS,
  INDICATOR_FEED_DETAILS,
  INDICATOR_FEEDS,
  INDICATOR_FREQUENCIES,
  INDICATOR_FREQUENCY_LABELS,
  type IndicatorCategory,
  type IndicatorDetail,
  type IndicatorFeed,
  type IndicatorFrequency,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation } from '@/lib/api/query';

/**
 * Adds an indicator, or changes one when `indicator` is given. The Strategy
 * Office keeps them (ADR-056).
 */
export function IndicatorDialog({
  indicator,
  onClose,
}: {
  indicator?: IndicatorDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(indicator?.name ?? '');
  const [category, setCategory] = useState<IndicatorCategory>(
    indicator?.category ?? 'ECONOMY',
  );
  const [unit, setUnit] = useState(indicator?.unit ?? '');
  const [frequency, setFrequency] = useState<IndicatorFrequency>(
    indicator?.frequency ?? 'MONTHLY',
  );
  const [source, setSource] = useState(indicator?.source ?? '');
  const [sourceUrl, setSourceUrl] = useState(indicator?.sourceUrl ?? '');
  const [description, setDescription] = useState(
    indicator?.description ?? '',
  );
  const [feed, setFeed] = useState<IndicatorFeed | ''>(indicator?.feed ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onError = (error: ApiError) => setErrors(error.fieldErrors);
  const create = useApiMutation('createIndicator', {
    onError,
    onSuccess: async (created) => {
      await queryClient.invalidateQueries();
      onClose();
      await navigate({ to: '/indicators/$id', params: { id: created.id } });
    },
  });
  const update = useApiMutation('updateIndicator', {
    onError,
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const saving = create.isPending || update.isPending;
  const failed = create.error ?? update.error;
  const fieldNamed =
    failed instanceof ApiError && Object.keys(failed.fieldErrors).length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const local: Record<string, string> = {};
    if (name.trim().length < 2) local.name = 'Use at least 2 characters';
    if (!unit.trim()) local.unit = 'Say how values read, e.g. % or ₦ per $';
    setErrors(local);
    if (Object.keys(local).length) return;
    const body: CreateIndicatorInput = {
      name: name.trim(),
      category,
      unit: unit.trim(),
      frequency,
      source: source.trim() || null,
      sourceUrl: sourceUrl.trim() || null,
      description: description.trim() || null,
      feed: feed || null,
    };
    if (indicator) update.mutate({ params: { id: indicator.id }, body });
    else create.mutate({ body });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={indicator ? `Change ${indicator.name}` : 'Add an indicator'}
      description="Something outside the company to watch: the economy, your sector or a competitor."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="indicator" loading={saving}>
            {indicator ? 'Save' : 'Add indicator'}
          </Button>
        </>
      }
    >
      <form
        id="indicator"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {failed && !fieldNamed && (
          <Alert tone="danger">{errorMessage(failed)}</Alert>
        )}
        <Field
          label="Name"
          hint="e.g. Banking sector deposit growth, Peer bank A: mobile app users"
          error={errors.name}
          required
        >
          {(c) => (
            <Input
              {...c}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kind" error={errors.category} required>
            {(c) => (
              <Select
                {...c}
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as IndicatorCategory)
                }
              >
                {INDICATOR_CATEGORIES.map((k) => (
                  <option key={k} value={k}>
                    {INDICATOR_CATEGORY_LABELS[k]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Published"
            hint="How often a new value comes out"
            error={errors.frequency}
            required
          >
            {(c) => (
              <Select
                {...c}
                value={frequency}
                onChange={(e) =>
                  setFrequency(e.target.value as IndicatorFrequency)
                }
              >
                {INDICATOR_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {INDICATOR_FREQUENCY_LABELS[f]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field
          label="Fetch values automatically from"
          hint="An official feed SIMS reads each day and when you ask. Values can still be recorded by hand."
          error={errors.feed}
        >
          {(c) => (
            <Select
              {...c}
              value={feed}
              onChange={(e) => {
                const next = e.target.value as IndicatorFeed | '';
                setFeed(next);
                // The feed says what the figures are and where to check them.
                if (next) {
                  const details = INDICATOR_FEED_DETAILS[next];
                  setUnit(details.unit);
                  setSource(details.publisher);
                  setSourceUrl(details.pageUrl);
                }
              }}
            >
              <option value="">Nowhere: recorded by hand</option>
              {INDICATOR_FEEDS.map((f) => (
                <option key={f} value={f}>
                  {INDICATOR_FEED_DETAILS[f].publisher}:{' '}
                  {INDICATOR_FEED_DETAILS[f].label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Unit"
          hint="How values read: %, ₦ per $, $ per barrel, million users"
          error={errors.unit}
          required
        >
          {(c) => (
            <Input
              {...c}
              maxLength={30}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Source"
          hint="Who publishes it, so others can check the figures"
          error={errors.source}
        >
          {(c) => (
            <Input
              {...c}
              maxLength={120}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          )}
        </Field>
        <Field label="Source web address" error={errors.sourceUrl}>
          {(c) => (
            <Input
              {...c}
              type="url"
              inputMode="url"
              placeholder="https://"
              maxLength={500}
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Why it matters"
          hint="Which plans depend on it, and how to read it"
          error={errors.description}
        >
          {(c) => (
            <Textarea
              {...c}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
