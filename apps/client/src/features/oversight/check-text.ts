import type { OversightCheckKey, OversightGroup } from '@sims/contracts';

/** Each group's heading and the note on its total. */
export const GROUP_TEXT: Record<
  OversightGroup,
  { title: string; note: string }
> = {
  MISSING: { title: 'Missing', note: 'Gaps in the plan to fill' },
  OVERDUE: { title: 'Overdue', note: 'Dates that have passed' },
  OFF_TRACK: { title: 'Off track', note: 'Delayed or at risk' },
};

/** Each check's title and what to do about it. */
export const CHECK_TEXT: Record<
  OversightCheckKey,
  { title: string; hint: string }
> = {
  PILLAR_NO_OBJECTIVES: {
    title: 'Pillars with no objectives',
    hint: 'Heads of unit add objectives under each pillar on the Plan page.',
  },
  OBJECTIVE_NO_OWNER: {
    title: 'Objectives with no owner',
    hint: 'The Strategy Office names an owner on the strategy map.',
  },
  OBJECTIVE_NO_INITIATIVES: {
    title: 'Objectives with no initiatives',
    hint: 'Nothing is planned to deliver them yet.',
  },
  INITIATIVE_NO_OWNER: {
    title: 'Initiatives with no owner',
    hint: 'Shown against the sponsor, or the objective’s owner, to name one.',
  },
  INITIATIVE_NO_END_DATE: {
    title: 'Initiatives with no end date',
    hint: 'Without dates, nothing can be overdue or measured against plan.',
  },
  INITIATIVE_NOTHING_PLANNED: {
    title: 'Initiatives with nothing planned',
    hint: 'No milestones or tasks yet.',
  },
  TASK_NO_OWNER: {
    title: 'Tasks with no owner',
    hint: 'Shown against the initiative’s owner, to give each task to someone.',
  },
  TASK_NO_DUE_DATE: {
    title: 'Tasks with no due date',
    hint: 'Open tasks without a date.',
  },
  WAITING_FOR_INVITEE: {
    title: 'Waiting for someone to join',
    hint: 'Work given to people invited who have not joined yet; expired invitations first. Resend them under Administration.',
  },
  TO_BE_REVIEWED: {
    title: 'Initiatives to be reviewed',
    hint: 'Added by heads of unit; the Strategy Office or MD marks them reviewed.',
  },
  TASK_OVERDUE: {
    title: 'Tasks overdue',
    hint: 'Open tasks past their due date, longest overdue first.',
  },
  MILESTONE_OVERDUE: {
    title: 'Milestones overdue',
    hint: 'Not complete by their forecast (or baseline) date.',
  },
  INITIATIVE_PAST_END: {
    title: 'Initiatives past their end date',
    hint: 'Not closed by their forecast (or baseline) end.',
  },
  INITIATIVE_SLIPPING: {
    title: 'Initiatives slipping',
    hint: 'Early warning: still green or amber, but falling behind, stalled, or with a milestone slipping. Heading for red first.',
  },
  INITIATIVE_DELAYED: {
    title: 'Initiatives delayed',
    hint: 'In delivery and red.',
  },
  INITIATIVE_AT_RISK: {
    title: 'Initiatives at risk',
    hint: 'In delivery and amber.',
  },
  ELEMENT_OFF_TRACK: {
    title: 'Pillars and objectives off track',
    hint: 'From the initiatives that deliver them; delayed first.',
  },
};
