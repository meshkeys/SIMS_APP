import type { OnboardingStep } from '@sims/contracts';
import type { FormEvent } from 'react';
import { useApiMutation } from '@/lib/api/query';
import type { SaveTracker } from '../plan/save-tracker';
import { intentOf, type StepProps } from './setup-helpers';

/**
 * Continue (or "Save and finish later") on a step whose items save as they
 * are typed: wait for those saves, record the step as done, move on.
 */
export function useStepProgress(
  step: OnboardingStep,
  { onSaved }: Pick<StepProps, 'onSaved'>,
  tracker: SaveTracker,
) {
  const progress = useApiMutation('saveOnboardingProgress');
  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const intent = intentOf(event);
    // A box still focused saves as focus moves to the button: let it finish.
    await tracker.settle();
    progress.mutate(
      { body: { step } },
      { onSuccess: (next) => onSaved(next, intent) },
    );
  };
  return {
    onSubmit: (event: FormEvent) => void onSubmit(event),
    saving: progress.isPending,
    error: progress.error,
  };
}
