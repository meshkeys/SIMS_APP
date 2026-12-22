import type { Problem } from '@sims/contracts';

/** An error answer from the API (RFC 9457 Problem Details), or a network failure. */
export class ApiError extends Error {
  readonly status: number;
  /** Stable code, e.g. "INVALID_CREDENTIALS"; "NETWORK_ERROR" when offline. */
  readonly code: string;
  readonly problem: Problem | null;
  /** Seconds to wait before retrying (429). */
  readonly retryAfter: number | null;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    problem?: Problem | null;
    retryAfter?: number | null;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.problem = options.problem ?? null;
    this.retryAfter = options.retryAfter ?? null;
  }

  /** Field errors keyed by dotted path ("lines.0.claimedCompletion"). */
  get fieldErrors(): Record<string, string> {
    return Object.fromEntries(
      (this.problem?.errors ?? []).map((e) => [e.path, e.message]),
    );
  }

  static network(cause: unknown): ApiError {
    const error = new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message:
        'Could not reach the server. Check your connection and try again.',
    });
    error.cause = cause;
    return error;
  }
}

/** Names people see for request fields, where the field's own name is unclear. */
const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  name: 'Name',
  meetingDate: 'Date',
  startTime: 'Start time',
  endTime: 'End time',
  startDate: 'Start date',
  endDate: 'End date',
  dueDate: 'Due date',
  dueDateReason: 'Why it moved',
  baselineDate: 'Due date',
  baselineStartDate: 'Start date',
  forecastDate: 'Forecast date',
  assigneeId: 'Given to',
  assigneeInvitationId: 'Given to',
  ownerId: 'Owner',
  ownerInvitationId: 'Owner',
  sponsorId: 'Sponsor',
  leadId: 'Lead',
  chairId: 'Chair',
  attendeeIds: 'Attendees',
  departmentId: 'Department',
  workstreamId: 'Department part',
  projectId: 'Project',
  budgetLineId: 'Budget line',
  jobTitle: 'Designation',
  email: 'Email',
  password: 'Password',
  newPassword: 'New password',
  currentPassword: 'Current password',
  description: 'Description',
  notes: 'Notes',
  agenda: 'Agenda',
  minutes: 'Minutes',
  location: 'Where',
  roles: 'Roles',
  weight: 'Weight',
  claimedCompletion: 'Completion',
  estimatedCost: 'Estimated cost',
  budgeted: 'Budget',
  spent: 'Spent',
};

/** "endTime" → "End time"; "attendeeIds.1" → "Attendees (item 2)". */
export function fieldLabel(path: string): string {
  const parts = path.split('.').filter(Boolean);
  const named = parts.filter((p) => !/^\d+$/.test(p));
  const key = named.at(-1);
  if (!key) return '';
  const label =
    FIELD_LABELS[key] ??
    key
      .replace(/(Ids?|InvitationId)$/, '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/^./, (c) => c.toUpperCase());
  const index = parts.filter((p) => /^\d+$/.test(p)).at(-1);
  return index === undefined ? label : `${label} (item ${Number(index) + 1})`;
}

/** Each field the server refused, named the way people see it. */
export function fieldProblems(
  error: unknown,
): { path: string; label: string; message: string }[] {
  if (!(error instanceof ApiError)) return [];
  const seen = new Set<string>();
  return (error.problem?.errors ?? [])
    .map((e) => ({
      path: e.path,
      label: fieldLabel(e.path),
      message: e.message,
    }))
    .filter((e) => {
      const key = `${e.label}|${e.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

const sentence = (text: string) =>
  /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;

/**
 * A message fit to show a person, whatever went wrong. When the server
 * refused particular fields, it says which and why, one per line:
 *
 *   Please check:
 *   • End time: The meeting must end after it starts.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return error.retryAfter
        ? `Too many attempts. Try again in ${error.retryAfter} seconds.`
        : 'Too many attempts. Try again shortly.';
    }
    if (error.status >= 500) {
      return 'Something went wrong on our side. Please try again.';
    }
    const problems = fieldProblems(error);
    if (problems.length === 1) {
      const [p] = problems;
      return p!.label
        ? `${p!.label}: ${sentence(p!.message)}`
        : sentence(p!.message);
    }
    if (problems.length > 1) {
      return [
        'Please check:',
        ...problems.map((p) =>
          p.label
            ? `• ${p.label}: ${sentence(p.message)}`
            : `• ${sentence(p.message)}`,
        ),
      ].join('\n');
    }
    return error.problem?.detail ?? error.message;
  }
  return 'Something went wrong. Please try again.';
}

/** The server's message for a field (the first of `paths` it refused), to show under it. */
export function fieldError(
  error: unknown,
  ...paths: string[]
): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const errors = error.fieldErrors;
  for (const path of paths) {
    const found =
      errors[path] ??
      Object.entries(errors).find(([key]) => key.startsWith(`${path}.`))?.[1];
    if (found) return found;
  }
  return undefined;
}
