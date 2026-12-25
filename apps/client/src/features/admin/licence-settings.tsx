import type { LicenceDetail, LicenceStatus } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useRef,
  useState,
} from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Textarea } from '@/components/ui/form';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate } from '@/lib/format';
import { licenceSummary } from '@/lib/licence';

const STATE_BADGE: Record<
  LicenceStatus['state'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'info' }
> = {
  TRIAL: { label: 'Trial', tone: 'info' },
  ACTIVE: { label: 'Active', tone: 'success' },
  ENDING_SOON: { label: 'Ending soon', tone: 'warning' },
  GRACE: { label: 'Ended: grace period', tone: 'warning' },
  LOCKED: { label: 'Read-only', tone: 'danger' },
};

const PROBLEM: Record<NonNullable<LicenceDetail['problem']>, string> = {
  MALFORMED: 'is not a SIMS licence',
  UNKNOWN_KEY: 'was not issued for this version of SIMS',
  BAD_SIGNATURE: 'was changed after it was issued',
};

const limit = (used: number, max: number | null) =>
  max === null ? `${used} (no limit)` : `${used} of ${max}`;

/** Administration → Licence (ADR-068): what the install is licensed for, and installing a licence. */
export function LicenceSection() {
  const licence = useApiQuery('getLicence', {});
  if (licence.isPending) {
    return (
      <>
        <output className="sr-only">Loading the licence…</output>
        <Skeleton className="h-80" />
      </>
    );
  }
  if (licence.isError) {
    return (
      <Card>
        <ErrorState
          error={licence.error}
          onRetry={() => void licence.refetch()}
        />
      </Card>
    );
  }
  return (
    <>
      <LicenceCard detail={licence.data} />
      {licence.data.canInstall && <InstallCard detail={licence.data} />}
    </>
  );
}

function LicenceCard({ detail }: { detail: LicenceDetail }) {
  const badge = STATE_BADGE[detail.state];
  const terms = detail.licence;
  const pending = detail.usage.pendingInvitations;
  return (
    <Card aria-labelledby="licence-title">
      <CardHeader
        titleId="licence-title"
        title="Licence"
        description="One licence covers every company on this SIMS and everyone with access to any of them."
        action={<Badge tone={badge.tone}>{badge.label}</Badge>}
      />
      <CardBody className="flex flex-col gap-5">
        <Alert
          tone={
            detail.state === 'LOCKED'
              ? 'danger'
              : detail.state === 'ACTIVE'
                ? 'success'
                : detail.state === 'TRIAL'
                  ? 'info'
                  : 'warning'
          }
        >
          {licenceSummary(detail)}
        </Alert>
        {detail.problem && (
          <Alert tone="danger" title="The licence given does not check out">
            The licence{' '}
            {detail.source === 'SERVER_SETTINGS'
              ? 'in the server’s settings'
              : 'installed'}{' '}
            {PROBLEM[detail.problem]}, so the trial applies. Ask your SIMS
            supplier for a new copy.
          </Alert>
        )}
        <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
          <Fact label="Licensed to">
            {terms ? terms.licensee : 'No licence yet (trial)'}
          </Fact>
          <Fact label="Kind">
            {terms
              ? terms.kind === 'COMPLIMENTARY'
                ? 'Complimentary (given free)'
                : 'Paid'
              : `Trial from ${formatDate(detail.trialStartedOn)}`}
          </Fact>
          <Fact label="People with access">
            {limit(detail.usage.users, terms?.maxUsers ?? null)}
            {pending > 0 && (
              <span className="block text-xs text-ink-muted">
                and {pending === 1 ? '1 invitation' : `${pending} invitations`}{' '}
                not yet accepted, each holding a place
              </span>
            )}
          </Fact>
          <Fact label="Companies">
            {limit(detail.usage.organisations, terms?.maxOrganisations ?? null)}
          </Fact>
          <Fact label="Valid until">
            {terms
              ? terms.expiresOn
                ? formatDate(terms.expiresOn)
                : 'No end date'
              : detail.endsOn && `${formatDate(detail.endsOn)} (end of trial)`}
          </Fact>
          {terms && <Fact label="Licence number">{terms.id}</Fact>}
          <Fact label="Installed">
            {detail.source === 'SERVER_SETTINGS'
              ? 'From the server’s settings (SIMS_LICENCE or SIMS_LICENCE_FILE)'
              : detail.installedAt
                ? `${formatDate(detail.installedAt.slice(0, 10))}${
                    detail.installedBy ? ` by ${detail.installedBy}` : ''
                  }`
                : 'Not yet'}
          </Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">
        {label}
      </dt>
      <dd className="mt-1 text-ink">{children}</dd>
    </div>
  );
}

function InstallCard({ detail }: { detail: LicenceDetail }) {
  const queryClient = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [installed, setInstalled] = useState<string | null>(null);
  const install = useApiMutation('installLicence', {
    onSuccess: (updated) => {
      queryClient.setQueryData(apiKey('getLicence', {}), updated);
      void queryClient.invalidateQueries({
        queryKey: apiKey('getLicenceStatus', {}),
      });
      setInstalled(updated.licence?.licensee ?? null);
      setText('');
      setFileName(null);
    },
  });

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    setText(await chosen.text());
    setFileName(chosen.name);
    setInstalled(null);
    install.reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setInstalled(null);
    install.mutate({ body: { text } });
  };

  return (
    <Card aria-labelledby="install-licence-title">
      <CardHeader
        titleId="install-licence-title"
        title={detail.licence ? 'Install a new licence' : 'Install a licence'}
        description="Your SIMS supplier sends the licence as a file ending in .sims-licence. Choose the file, or paste its text. It replaces the licence in use."
      />
      <CardBody>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field
            label="Licence"
            hint={
              fileName
                ? `From ${fileName}`
                : 'Starts with -----BEGIN SIMS LICENCE-----'
            }
          >
            {(control) => (
              <Textarea
                {...control}
                rows={6}
                spellCheck={false}
                className="font-mono text-xs"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setFileName(null);
                }}
              />
            )}
          </Field>
          {installed && (
            <Alert tone="success">Licence for {installed} installed.</Alert>
          )}
          {install.isError && (
            <Alert tone="danger">{errorMessage(install.error)}</Alert>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              loading={install.isPending}
              disabled={!text.trim()}
            >
              Install licence
            </Button>
            <span className="text-sm text-ink-muted">or</span>
            <input
              ref={file}
              type="file"
              accept=".sims-licence,.txt,text/plain"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => void choose(e)}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => file.current?.click()}
            >
              <FileUp aria-hidden="true" />
              Choose licence file
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
