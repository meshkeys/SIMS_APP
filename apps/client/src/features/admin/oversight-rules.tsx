import {
  BOARD_RHYTHM_LABELS,
  BOARD_RHYTHMS,
  type BoardRhythm,
} from '@sims/contracts';
import { useId } from 'react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { NumberSetting } from './rule-fields';
import type { RulesSectionProps } from './rules-draft';

/**
 * Board oversight (slice 56e, ADR-071): how often the Board reviews, who may
 * raise interventions, and how long management has to answer before a
 * question goes to the MD/CEO. Part of the versioned rules, so a change is
 * proposed and approved like any other.
 */
export function OversightRules({
  draft,
  onChange,
  errors,
  editable,
}: RulesSectionProps) {
  const rules = draft.oversight;
  const rhythmId = useId();
  const error = (path: string) => errors.get(`oversight.${path}`);

  return (
    <div className="flex flex-col gap-6">
      <Card aria-labelledby="oversight-rhythm-title">
        <CardHeader
          titleId="oversight-rhythm-title"
          title="Review rhythm"
          description="Management reviews progress every reporting cycle (see Reporting cycles). The Board reviews the strategy less often, at its meetings, from the Board pack."
        />
        <CardBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor={rhythmId} className="text-sm font-medium text-ink">
              The Board reviews
            </label>
            <Select
              id={rhythmId}
              className="w-auto min-w-48"
              value={rules.boardReview}
              disabled={!editable}
              onChange={(e) =>
                onChange(
                  (c) =>
                    (c.oversight.boardReview = e.target.value as BoardRhythm),
                )
              }
            >
              {BOARD_RHYTHMS.map((r) => (
                <option key={r} value={r}>
                  {BOARD_RHYTHM_LABELS[r]}
                </option>
              ))}
            </Select>
            <p className="text-xs text-ink-muted">
              A Board pack’s matters arising cover the whole of this period: the
              questions still open, and those closed since it began.
            </p>
          </div>
        </CardBody>
      </Card>

      <Card aria-labelledby="oversight-answers-title">
        <CardHeader
          titleId="oversight-answers-title"
          title="Answering the Board"
          description="Days management has to answer. A question still waiting after that is marked overdue, and the MD/CEO and the Strategy Office are told, once."
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <NumberSetting
            label="Answer a question within"
            unit="days"
            min={1}
            max={90}
            value={rules.answerQuestionsWithinDays}
            disabled={!editable}
            error={error('answerQuestionsWithinDays')}
            onChange={(v) =>
              onChange((c) => (c.oversight.answerQuestionsWithinDays = v))
            }
          />
          <NumberSetting
            label="Answer an intervention within"
            unit="days"
            min={1}
            max={90}
            value={rules.answerInterventionsWithinDays}
            disabled={!editable}
            error={error('answerInterventionsWithinDays')}
            onChange={(v) =>
              onChange((c) => (c.oversight.answerInterventionsWithinDays = v))
            }
          />
        </CardBody>
      </Card>

      <Card aria-labelledby="oversight-intervene-title">
        <CardHeader
          titleId="oversight-intervene-title"
          title="Who may intervene"
          description="An intervention is a concern that needs action; the MD/CEO hears of it as well as the people on the item. Everyone else asks questions."
        />
        <CardBody className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked
              disabled
            />
            The Board, this company’s and the group’s (always)
          </label>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={rules.groupExecutivesMayIntervene}
              disabled={!editable}
              onChange={(e) =>
                onChange(
                  (c) =>
                    (c.oversight.groupExecutivesMayIntervene =
                      e.target.checked),
                )
              }
            />
            Group executives looking in from the parent company
          </label>
        </CardBody>
      </Card>
    </div>
  );
}
