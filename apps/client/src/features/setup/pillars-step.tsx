import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { request } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation } from '@/lib/api/query';
import { BoxList } from '../plan/box-list';
import { useSaveTracker } from '../plan/save-tracker';
import { guidanceFor } from './level-guidance';
import {
  isLive,
  levelNameProblem,
  pluralise,
  type StepProps,
} from './setup-helpers';
import { NeedsVision, StepLoading } from './step-parts';
import { StepFooter } from './step-footer';
import { useStepProgress } from './step-progress';
import type { OnboardingState } from '@sims/contracts';
import { usePlanItems } from '../plan/use-plan-items';

type Plan = NonNullable<OnboardingState['plan']>;

const FORM_ID = 'setup-pillars';

/** Step 3: the big areas of focus, one box each. */
export function PillarsStep(props: StepProps) {
  const plan = props.state.plan;
  if (!plan) return <NeedsVision onBack={props.onBack} />;
  return <Pillars {...props} plan={plan} />;
}

function Pillars({ state, onSaved, onBack, plan }: StepProps & { plan: Plan }) {
  const items = usePlanItems(plan);
  const tracker = useSaveTracker();
  const step = useStepProgress('pillars', { onSaved }, tracker);
  const level = plan.levels[0];
  const guidance = guidanceFor(plan.template, 0, plan.levels.length);
  const label = level?.label ?? 'Strategic pillar';

  if (items.loading) return <StepLoading />;

  return (
    <form
      id={FORM_ID}
      noValidate
      onSubmit={step.onSubmit}
      className="flex flex-col gap-6"
    >
      <Card aria-labelledby="pillars-title">
        <CardHeader
          titleId="pillars-title"
          title={`Your ${(level?.pluralLabel ?? 'strategic pillars').toLowerCase()}`}
          description={`${guidance.what} Type one in each box.`}
        />
        <CardBody className="flex flex-col gap-4">
          {plan.vision && (
            <p className="rounded-md bg-surface-muted px-4 py-3 text-sm text-ink">
              <span className="block text-xs font-medium tracking-wider text-ink-muted uppercase">
                Your vision
              </span>
              {plan.vision}
            </p>
          )}
          <BoxList
            label={label}
            items={items.pillars.map((p) => ({
              id: p.id,
              code: p.code,
              title: p.title,
            }))}
            minBoxes={6}
            placeholder={`e.g. ${guidance.examples[0] ?? 'Customer growth'}`}
            suggestions={guidance.examples}
            tracker={tracker}
            create={(title) =>
              request('createElement', {
                params: { id: plan.id },
                body: { title },
              })
            }
            rename={(id, title) =>
              request('updateElement', { params: { id }, body: { title } })
            }
            remove={(id) => request('deleteElement', { params: { id } })}
          />
          {items.error && (
            <Alert tone="danger">
              Your items could not be loaded: {errorMessage(items.error)}
            </Alert>
          )}
          <LevelWords
            state={state}
            plan={plan}
            itemTitles={items.pillars.map((p) => p.title)}
          />
        </CardBody>
      </Card>
      {step.error && <Alert tone="danger">{errorMessage(step.error)}</Alert>}
      <StepFooter
        formId={FORM_ID}
        saving={step.saving}
        onBack={onBack}
        live={isLive(state)}
        canContinue={items.pillars.length > 0}
      />
      {items.pillars.length === 0 && (
        <p className="-mt-3 text-right text-xs text-ink-muted">
          Add at least one {label.toLowerCase()} to continue.
        </p>
      )}
    </form>
  );
}

/**
 * "Use different words?": what the organisation calls its pillars and
 * objectives (e.g. Themes and Goals). Folded away: most keep the defaults.
 */
function LevelWords({
  state,
  plan,
  itemTitles,
}: Pick<StepProps, 'state'> & { plan: Plan; itemTitles: string[] }) {
  const queryClient = useQueryClient();
  const [top, setTop] = useState(plan.levels[0]?.label ?? '');
  const [second, setSecond] = useState(plan.levels[1]?.label ?? '');
  const save = useApiMutation('saveOnboardingFramework', {
    onSuccess: async (next) => {
      queryClient.setQueryData(apiKey('getOnboarding', {}), next);
      await queryClient.invalidateQueries();
    },
  });
  const labels = [top, second];
  const changed = plan.levels.some(
    (level, index) => index < 2 && labels[index]!.trim() !== level.label,
  );
  const problems = labels.map((l) => levelNameProblem(l, itemTitles));
  const valid = labels.every(
    (l, i) => i >= plan.levels.length || (l.trim().length >= 2 && !problems[i]),
  );

  return (
    <details className="rounded-md border border-dashed border-border-strong p-3">
      <summary className="cursor-pointer text-sm font-medium text-ink">
        Use different words?
      </summary>
      <p className="mt-1 text-xs text-ink-muted">
        If your organisation says, for example, “Themes” and “Goals”, rename
        them here. Every screen will use your words. This is the word for all of
        them, not the name of one: each pillar stands on its own in the boxes
        above.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Instead of “Strategic pillar”" error={problems[0]}>
          {(control) => (
            <Input
              {...control}
              value={top}
              maxLength={60}
              onChange={(e) => setTop(e.target.value)}
            />
          )}
        </Field>
        {plan.levels[1] && (
          <Field label="Instead of “Strategic objective”" error={problems[1]}>
            {(control) => (
              <Input
                {...control}
                value={second}
                maxLength={60}
                onChange={(e) => setSecond(e.target.value)}
              />
            )}
          </Field>
        )}
      </div>
      {save.error && (
        <Alert tone="danger" className="mt-3">
          {errorMessage(save.error)}
        </Alert>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="mt-3"
        disabled={!changed || !valid}
        loading={save.isPending}
        onClick={() =>
          save.mutate({
            body: {
              template: plan.template,
              levels: plan.levels.map((level, index) => {
                const label = index < 2 ? labels[index]!.trim() : level.label;
                return {
                  id: level.id,
                  label,
                  pluralLabel:
                    label === level.label
                      ? level.pluralLabel
                      : pluralise(label),
                  codePrefix: level.codePrefix ?? label.charAt(0).toUpperCase(),
                  allowsKpis: level.allowsKpis,
                };
              }),
              terminology: state.organisation.terminology,
            },
          })
        }
      >
        Save the words
      </Button>
    </details>
  );
}
