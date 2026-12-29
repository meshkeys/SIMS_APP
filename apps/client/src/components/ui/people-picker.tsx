import type { InviteeRef, PersonRef, Role } from '@sims/contracts';
import { useState } from 'react';
import { useApiQuery } from '@/lib/api/query';
import { inviteeName, inviteeValue } from '@/lib/assignee';
import { useDebounced } from '@/lib/use-debounced';
import { SearchPicker } from './search-picker';

/**
 * Choose a person from the organisation's directory (name, email or job
 * title). Reused wherever someone is assigned: owner, sponsor, assignee.
 */
export function PeoplePicker({
  label,
  value,
  onChange,
  onlyRole,
  departmentId,
  hint,
  error,
  required,
  initialPerson,
  initialInvitee,
  includeInvited = false,
  placeholder = 'Search by name or job title',
}: {
  label: string;
  /**
   * The chosen membership id, or null. With `includeInvited`, someone
   * invited is `invitation:<id>` (see `splitPerson` in lib/assignee).
   */
  value: string | null;
  onChange: (value: string | null) => void;
  /** Only offer people holding this role (e.g. sponsors). */
  onlyRole?: Role;
  /** Only offer people in this department. */
  departmentId?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Who is assigned now, so an edit form shows them before any search. */
  initialPerson?: PersonRef | null;
  /** Someone invited who holds it now, shown before any search. */
  initialInvitee?: InviteeRef | null;
  /**
   * Also offer people invited who have not joined yet: the work waits for
   * them and they are emailed about it (ADR-040).
   */
  includeInvited?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const q = useDebounced(text, 250);
  const members = useApiQuery(
    'listMembers',
    {
      query: { q: q || undefined, role: onlyRole, departmentId, pageSize: 8 },
    },
    { placeholderData: (previous) => previous },
  );
  const invitees = useApiQuery(
    'listInvitees',
    { query: { q: q || undefined } },
    {
      enabled: includeInvited && !onlyRole,
      placeholderData: (previous) => previous,
    },
  );
  const invited =
    includeInvited && !onlyRole
      ? (invitees.data ?? []).map((i) => ({
          id: inviteeValue(i.invitationId),
          label: inviteeName(i),
          detail: `Invited, not joined yet · ${i.name ? i.email : (i.jobTitle ?? 'will be emailed')}`,
        }))
      : [];
  return (
    <SearchPicker
      label={label}
      value={value}
      onChange={onChange}
      onSearch={setText}
      searching={members.isFetching || invitees.isFetching}
      items={[
        ...(members.data?.items ?? []).map((m) => ({
          id: m.membershipId,
          label: m.name,
          detail:
            [m.jobTitle, m.department?.name].filter(Boolean).join(' · ') ||
            m.email,
        })),
        ...invited,
      ]}
      initial={
        initialPerson
          ? {
              id: initialPerson.membershipId,
              label: initialPerson.name,
              detail: initialPerson.jobTitle,
            }
          : initialInvitee
            ? {
                id: inviteeValue(initialInvitee.invitationId),
                label: inviteeName(initialInvitee),
                detail: 'Invited, not joined yet',
              }
            : null
      }
      placeholder={placeholder}
      empty="No one matches"
      hint={hint}
      error={error}
      required={required}
    />
  );
}
