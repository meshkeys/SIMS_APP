import {
  type FrameworkTemplate,
  type FrameworkTemplateView,
  MAX_FRAMEWORK_LEVELS,
  type OnboardingState,
  onboardingFrameworkSchema,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { plural } from '@/lib/format';
import { CustomFieldsCard } from './custom-fields-card';
import { FrameworkPreview } from './framework-preview';
import {
  isLive,
  codePrefixFor,
  intentOf,
  issuesByPath,
  pluralise,
  type StepProps,
} from './setup-helpers';
import { StepFooter } from './step-footer';
import { KindsLegend, type Plan, StrategyBuilder } from './strategy-builder';

const FORM_ID = 'setup-framework';

export interface DraftLevel {
  /** React key; the level's id once saved. */
  key: string;
  id?: string;
  label: string;
  pluralLabel: string;
  codePrefix: string;
  allowsKpis: boolean;
}
type Terms = OnboardingState['organisation']['terminology'];

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

const fromTemplate = (template: FrameworkTemplateView): DraftLevel[] =>
  template.levels.map((level) => ({ ...level, key: newKey() }));

const fromPlan = (plan: Plan): DraftLevel[] =>
  plan.levels.map((level) => ({
    key: level.id,
    id: level.id,
    label: level.label,
    pluralLabel: level.pluralLabel,
    codePrefix: level.codePrefix ?? codePrefixFor(level.label),
    allowsKpis: level.allowsKpis,
  }));

/** True when the levels on screen differ from the saved plan's. */
const levelsChanged = (
  plan: Plan | null,
  template: FrameworkTemplate,
  levels: DraftLevel[],
) =>
  !plan ||
  plan.template !== template ||
  plan.levels.length !== levels.length ||
  levels.some((level, i) => {
    const saved = plan.levels[i]!;
    return level.id !== saved.id || level.label.trim() !== saved.label;
  });

/** What we suggest first, by sector. */
const recommendedFor = (
  sector: OnboardingState['organisation']['sector'],
): { template: FrameworkTemplate; note: string } =>
  sector === 'PUBLIC'
    ? {
        template: 'PUBLIC_SECTOR_RESULTS',
        note: 'Recommended for government and public bodies',
      }
    : sector === 'NON_PROFIT'
      ? {
          template: 'BALANCED_SCORECARD',
          note: 'Recommended for non-profit organisations',
        }
      : {
          template: 'STRATEGIC_PILLARS',
          note: 'Recommended for private companies',
        };

/** Step 2: "How is your strategy structured?", and what is in it. */
export function FrameworkStep(props: StepProps) {
  const templates = useApiQuery('listFrameworkTemplates', {});
  if (templates.isPending) {
    return (
      <>
        <output className="sr-only">Loading frameworks…</output>
        <Skeleton className="h-96" />
      </>
    );
  }
  if (templates.isError) {
    return (
      <Card>
        <ErrorState
          error={templates.error}
          onRetry={() => void templates.refetch()}
        />
      </Card>
    );
  }
  return <FrameworkForm {...props} templates={templates.data} />;
}

function FrameworkForm({
  state,
  onSaved,
  onBack,
  templates,
}: StepProps & { templates: FrameworkTemplateView[] }) {
  const plan = state.plan;
  const recommended = recommendedFor(state.organisation.sector);
  const live = isLive(state);
  const queryClient = useQueryClient();
  const [template, setTemplate] = useState<FrameworkTemplate>(
    plan?.template ?? recommended.template,
  );
  const [levels, setLevels] = useState<DraftLevel[]>(() =>
    plan
      ? fromPlan(plan)
      : fromTemplate(templates.find((t) => t.key === template)!),
  );
  const [terms, setTerms] = useState<Terms>(state.organisation.terminology);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useApiMutation('saveOnboardingFramework');

  const choose = (key: FrameworkTemplate) => {
    setTemplate(key);
    setErrors({});
    setLevels(
      plan && plan.template === key
        ? fromPlan(plan)
        : fromTemplate(templates.find((t) => t.key === key)!),
    );
  };
  const renameLevel = (index: number, label: string) =>
    setLevels((all) =>
      all.map((level, i) =>
        i === index
          ? {
              ...level,
              label,
              pluralLabel: pluralise(label),
              // Saved levels keep their prefix, so existing codes stay meaningful.
              codePrefix: level.id ? level.codePrefix : codePrefixFor(label),
            }
          : level,
      ),
    );
  const restarting =
    plan !== null && plan.template !== template && plan.elementCount > 0;

  /** The framework as the API takes it, checked with the shared schema. */
  const checkedBody = () => {
    const parsed = onboardingFrameworkSchema.safeParse({
      template,
      // Ids only make sense for the plan's own template.
      levels: levels.map(({ key: _key, id, ...level }) =>
        plan?.template === template && id ? { id, ...level } : level,
      ),
      terminology: terms,
    });
    if (!parsed.success) setErrors(issuesByPath(parsed.error.issues));
    else setErrors({});
    return parsed.success ? parsed.data : null;
  };

  /**
   * Items hang off saved levels: before adding one, save the framework if
   * it is new or its levels changed. Returns the saved plan.
   */
  const ensureSaved = async (): Promise<Plan> => {
    if (plan && !levelsChanged(plan, template, levels)) return plan;
    const body = checkedBody();
    if (!body) throw new Error('Name every level above first.');
    try {
      const next = await save.mutateAsync({ body });
      queryClient.setQueryData(apiKey('getOnboarding', {}), next);
      setLevels(fromPlan(next.plan!));
      return next.plan!;
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fieldErrors);
      throw error;
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const intent = intentOf(event);
    const body = checkedBody();
    if (!body) return;
    save.mutate(
      { body },
      {
        onSuccess: (next) => onSaved(next, intent),
        onError: (error) => {
          if (error instanceof ApiError) setErrors(error.fieldErrors);
        },
      },
    );
  };
  const otherError =
    save.isError && Object.keys(errors).length === 0
      ? errorMessage(save.error)
      : null;
  const chosen = templates.find((t) => t.key === template)!;

  return (
    <form
      id={FORM_ID}
      noValidate
      onSubmit={onSubmit}
      className="flex flex-col gap-6"
    >
      <Card aria-labelledby="framework-title">
        <CardHeader
          titleId="framework-title"
          title="How is your strategy structured?"
          description="Start from a framework, then rename, add or remove levels so SIMS speaks your organisation's language."
        />
        <CardBody>
          <fieldset>
            <legend className="sr-only">Starting framework</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {templates.map((option) => {
                const selected = option.key === template;
                // Once live, another framework would start the map again.
                const locked = live && !selected;
                return (
                  <label
                    key={option.key}
                    className={cn(
                      'flex flex-col gap-1 rounded-card border p-4 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary',
                      locked
                        ? 'cursor-not-allowed opacity-50'
                        : 'cursor-pointer',
                      selected
                        ? 'border-2 border-primary bg-primary-soft'
                        : 'border-border bg-surface hover:border-ink-subtle',
                    )}
                  >
                    <input
                      type="radio"
                      name="template"
                      value={option.key}
                      checked={selected}
                      onChange={() => choose(option.key)}
                      disabled={locked}
                      className="sr-only"
                    />
                    <span className="text-sm font-semibold text-ink">
                      {option.name}
                    </span>
                    <span className="text-xs text-ink-muted">
                      {option.description}
                    </span>
                    {option.key === recommended.template && (
                      <Badge
                        tone="success"
                        className="mt-2 self-start whitespace-normal"
                      >
                        {recommended.note}
                      </Badge>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
          {live && (
            <p className="mt-3 text-sm text-ink-muted">
              The framework is fixed now that the workspace is live. You can
              still rename, add or remove levels below.
            </p>
          )}
          {restarting && (
            <Alert tone="warning" className="mt-4">
              Choosing {chosen.name} starts the levels again and removes the{' '}
              {plural(plan.elementCount, 'item')} already in your plan.
            </Alert>
          )}
          {chosen.starterElements.length > 0 && plan?.template !== template && (
            <p className="mt-4 text-sm text-ink-muted">
              Starts with {chosen.starterElements.join(', ')}.
            </p>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card aria-labelledby="levels-title">
          <CardHeader
            titleId="levels-title"
            title="Your strategy, level by level"
            description="Name each level in your own words, then add what is in it. Everything is saved as you add it, and can be changed later."
          />
          <CardBody className="flex flex-col gap-4">
            <KindsLegend />
            {otherError && <Alert tone="danger">{otherError}</Alert>}
            {errors.levels && (
              <p className="text-sm text-danger">{errors.levels}</p>
            )}
            <StrategyBuilder
              template={template}
              plan={plan}
              levels={levels}
              terms={terms}
              errors={errors}
              onRenameLevel={renameLevel}
              onRemoveLevel={
                levels.length > 1
                  ? (index) =>
                      setLevels((all) => all.filter((_, i) => i !== index))
                  : undefined
              }
              onAddLevel={() =>
                setLevels((all) => [
                  ...all,
                  {
                    key: newKey(),
                    label: '',
                    pluralLabel: '',
                    codePrefix: 'L',
                    allowsKpis: true,
                  },
                ])
              }
              canAddLevel={levels.length < MAX_FRAMEWORK_LEVELS}
              onRenameTerm={(key, value) =>
                setTerms((t) => ({ ...t, [key]: value }))
              }
              ensureSaved={ensureSaved}
            />
          </CardBody>
        </Card>
        <div className="xl:sticky xl:top-6 xl:self-start">
          <FrameworkPreview
            levels={levels}
            terms={terms}
            vision={plan?.vision ?? null}
          />
        </div>
      </div>

      <CustomFieldsCard fields={state.customFields} />

      <StepFooter
        formId={FORM_ID}
        saving={save.isPending}
        onBack={onBack}
        live={isLive(state)}
      />
    </form>
  );
}
