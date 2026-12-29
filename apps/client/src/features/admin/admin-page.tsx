import {
  AUDIT_READER_ROLES,
  GROUP_ADMIN_ROLES,
  INVITER_ROLES,
  LICENCE_ADMIN_ROLES,
  ONBOARDING_ROLES,
  type Role,
  STRATEGY_EDITOR_ROLES,
} from '@sims/contracts';
import { getRouteApi, Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { useSession } from '@/auth/use-auth';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { hasAnyRole } from '@/lib/access';
import { cn } from '@/lib/cn';
import { AuditLog } from './audit-log';
import { DepartmentsAdmin } from './departments-admin';
import { GroupSection } from './group-settings';
import { LicenceSection } from './licence-settings';
import { OrganisationSettingsSection } from './organisation-settings';
import { PeopleAdmin } from './people-admin';
import { ProjectSettingsSection } from './project-settings';
import { ReminderSettingsSection } from './reminder-settings';
import { type RulesSection, RulesWorkspace } from './rules-workspace';

const route = getRouteApi('/app/admin');

const RULES_READERS: readonly Role[] = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
];

/** Every section, in menu order, with who may open it. */
const SECTIONS = [
  {
    key: 'organisation',
    label: 'Organisation',
    note: 'Name, currency, time zone, terms',
    roles: RULES_READERS,
  },
  {
    key: 'reminders',
    label: 'Reminder emails',
    note: 'Weekly email, due soon, nudges',
    roles: STRATEGY_EDITOR_ROLES,
  },
  {
    key: 'projects',
    label: 'PMO',
    note: 'Who can create projects',
    roles: STRATEGY_EDITOR_ROLES,
  },
  {
    key: 'rules',
    label: 'RAG & health rules',
    note: 'Thresholds and overrides',
    roles: RULES_READERS,
  },
  {
    key: 'escalation',
    label: 'Escalation rules',
    note: 'Ladder and timings',
    roles: RULES_READERS,
  },
  {
    key: 'cycle',
    label: 'Reporting cycles',
    note: 'Cadence, windows, who checks',
    roles: RULES_READERS,
  },
  {
    key: 'rights',
    label: 'Decision rights',
    note: 'Who approves changes, by size',
    roles: RULES_READERS,
  },
  {
    key: 'oversight',
    label: 'Board oversight',
    note: 'Board rhythm, answer times',
    roles: RULES_READERS,
  },
  {
    key: 'versions',
    label: 'Rule versions',
    note: 'Every rule change, read-only',
    roles: RULES_READERS,
  },
  {
    key: 'people',
    label: 'Users & roles',
    note: 'Invite, change roles, end access',
    roles: INVITER_ROLES,
  },
  {
    key: 'departments',
    label: 'Departments',
    note: 'How the organisation is structured',
    roles: INVITER_ROLES,
  },
  {
    key: 'group',
    label: 'Group of companies',
    note: 'Subsidiaries and group oversight',
    roles: GROUP_ADMIN_ROLES,
  },
  {
    key: 'audit',
    label: 'Audit log',
    note: 'Every change, read-only',
    roles: AUDIT_READER_ROLES,
  },
  {
    key: 'licence',
    label: 'Licence',
    note: 'What SIMS is licensed for',
    roles: LICENCE_ADMIN_ROLES,
  },
] as const;
type SectionKey = (typeof SECTIONS)[number]['key'];

const RULES_SECTIONS: readonly SectionKey[] = [
  'rules',
  'escalation',
  'cycle',
  'rights',
  'oversight',
  'versions',
];
const isRulesSection = (key: SectionKey): key is RulesSection =>
  RULES_SECTIONS.includes(key);

/**
 * Governance and configuration. Each person sees only the sections their
 * roles allow: rules for the Strategy Office and the MD/CEO, people and
 * departments for those who manage access, the audit log for internal audit too.
 */
export function AdminPage() {
  const session = useSession();
  const search = route.useSearch();
  const allowed = SECTIONS.filter((s) => hasAnyRole(session, s.roles));
  const current =
    allowed.find((s) => s.key === search.section) ??
    allowed.find((s) => s.key === 'rules') ??
    allowed[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Administration · Governance & configuration"
        title="Administration"
        description="Rule changes follow maker-checker: proposed here, approved by the MD/CEO, logged in full."
      />
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Administration sections">
          <Card>
            <ul className="flex flex-col gap-1 p-2">
              {hasAnyRole(session, ONBOARDING_ROLES) && (
                <li>
                  {/* The set-up wizard's strategy steps, reopened: "Save and
                      finish later" during set-up has to lead back somewhere. */}
                  <Link
                    to="/setup"
                    search={{ step: 2 }}
                    className="block rounded-md px-3 py-2 hover:bg-surface-muted"
                  >
                    <span className="flex items-center gap-1 text-sm font-medium text-ink">
                      Strategy set-up
                      <ArrowUpRight aria-hidden="true" className="size-3.5" />
                    </span>
                    <span className="block text-xs text-ink-muted">
                      Vision, pillars, objectives, initiatives, tasks
                    </span>
                  </Link>
                </li>
              )}
              {allowed.map((s) => (
                <li key={s.key}>
                  <Link
                    to="/admin"
                    search={{ section: s.key }}
                    aria-current={s.key === current?.key ? 'page' : undefined}
                    className={cn(
                      'relative block rounded-md px-3 py-2 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full',
                      s.key === current?.key
                        ? 'bg-primary-soft before:bg-gold'
                        : 'hover:bg-surface-muted',
                    )}
                  >
                    <span className="block text-sm font-medium text-ink">
                      {s.label}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {s.note}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </nav>

        <div className="flex min-w-0 flex-col gap-6">
          {current && isRulesSection(current.key) && (
            <RulesWorkspace section={current.key} />
          )}
          {current?.key === 'organisation' && <OrganisationSettingsSection />}
          {current?.key === 'reminders' && <ReminderSettingsSection />}
          {current?.key === 'projects' && <ProjectSettingsSection />}
          {current?.key === 'people' && <PeopleAdmin />}
          {current?.key === 'departments' && <DepartmentsAdmin />}
          {current?.key === 'group' && <GroupSection />}
          {current?.key === 'audit' && <AuditLog />}
          {current?.key === 'licence' && <LicenceSection />}
        </div>
      </div>
    </div>
  );
}
