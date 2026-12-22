import type {
  IndicatorImportPreview,
  IndicatorImportResult,
  IndicatorImportRow,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { download, upload } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import { useApiQuery } from '@/lib/api/query';
import { plural } from '@/lib/format';
import { saveFile } from '@/lib/save-file';

/**
 * Indicator values from one sheet (slice 51a, ADR-056): download the
 * template, fill it in, upload it. Nothing is added until every row is right.
 */
export function IndicatorsBulkPage() {
  const list = useApiQuery('listIndicators', { query: { archived: 'false' } });
  if (list.isPending) return <Skeleton className="h-64" />;
  if (list.isError)
    return (
      <Card>
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      </Card>
    );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Market indicators"
        title="Upload values"
        documentTitle="Upload indicator values"
        description="Record many values at once, for example a year of monthly inflation figures, from one sheet."
        actions={
          <Link
            to="/indicators"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Back to the indicators
          </Link>
        }
      />
      {!list.data.can.manage ? (
        <Card>
          <EmptyState
            title="For the Strategy Office"
            description="Only the Strategy Office and administrators record indicator values."
          />
        </Card>
      ) : list.data.items.length === 0 ? (
        <Card>
          <EmptyState
            title="Add the indicators first"
            description="The sheet names an indicator on each row. Add them on Market indicators, then come back."
          />
        </Card>
      ) : (
        <BulkUpload />
      )}
    </div>
  );
}

type State =
  | { step: 'idle' }
  | { step: 'checking'; file: File }
  | { step: 'preview'; file: File; preview: IndicatorImportPreview }
  | { step: 'adding'; file: File; preview: IndicatorImportPreview }
  | { step: 'done'; result: IndicatorImportResult };

function BulkUpload() {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ step: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);

  const getTemplate = async () => {
    setTemplateBusy(true);
    setError(null);
    try {
      const file = await download('downloadIndicatorImportTemplate', {});
      saveFile(file.blob, file.fileName);
    } catch (e) {
      setError(`The template could not be downloaded: ${errorMessage(e)}`);
    } finally {
      setTemplateBusy(false);
    }
  };

  const check = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setError(null);
    setState({ step: 'checking', file });
    try {
      const preview = await upload('previewIndicatorImport', {}, file);
      setState({ step: 'preview', file, preview });
    } catch (e) {
      setState({ step: 'idle' });
      setError(errorMessage(e));
    }
  };

  const add = async () => {
    if (state.step !== 'preview') return;
    setError(null);
    setState({ ...state, step: 'adding' });
    try {
      const result = await upload('applyIndicatorImport', {}, state.file);
      setState({ step: 'done', result });
      await queryClient.invalidateQueries();
    } catch (e) {
      setState({ ...state, step: 'preview' });
      setError(errorMessage(e));
    }
  };

  const preview =
    state.step === 'preview' || state.step === 'adding' ? state.preview : null;

  return (
    <>
      <Card>
        <CardHeader
          title="1. Download the template"
          description="One sheet, Indicator values: a row per value, with the indicator (from a drop-down), the date the value is for, the value and a note. The first sheet explains which date to use for monthly and quarterly figures."
        />
        <CardBody>
          <Button
            variant="secondary"
            loading={templateBusy}
            onClick={() => void getTemplate()}
          >
            {!templateBusy && <Download aria-hidden="true" />}
            Download the template
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="2. Upload the filled-in template"
          description="SIMS checks every row first and shows what it will add. Nothing changes until you confirm."
        />
        <CardBody className="flex flex-wrap items-center gap-3">
          <input
            ref={input}
            type="file"
            aria-label="The filled-in template"
            tabIndex={-1}
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => void check(e.target.files?.[0])}
          />
          <Button
            variant={preview ? 'secondary' : 'primary'}
            loading={state.step === 'checking'}
            disabled={state.step === 'adding'}
            onClick={() => input.current?.click()}
          >
            {state.step !== 'checking' && <Upload aria-hidden="true" />}
            {preview ? 'Upload it again' : 'Choose the file'}
          </Button>
          {state.step === 'checking' && (
            <span className="text-sm text-ink-muted">
              Checking {state.file.name}…
            </span>
          )}
        </CardBody>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {state.step === 'done' && (
        <Alert tone="success">
          {state.result.created > 0
            ? `Added ${plural(state.result.created, 'value')}.`
            : 'Nothing new to add.'}{' '}
          <Link
            to="/indicators"
            className="font-medium underline underline-offset-4"
          >
            See the indicators
          </Link>
        </Alert>
      )}

      {preview && (
        <Preview
          preview={preview}
          adding={state.step === 'adding'}
          onAdd={() => void add()}
        />
      )}
    </>
  );
}

const STATUS: Record<
  IndicatorImportRow['status'],
  { label: string; tone: 'success' | 'neutral' | 'danger' }
> = {
  CREATE: { label: 'Will be added', tone: 'success' },
  EXISTS: { label: 'Already there', tone: 'neutral' },
  ERROR: { label: 'Problem', tone: 'danger' },
};

function Preview({
  preview,
  adding,
  onAdd,
}: {
  preview: IndicatorImportPreview;
  adding: boolean;
  onAdd: () => void;
}) {
  const [onlyProblems, setOnlyProblems] = useState(preview.errors > 0);
  const toAdd = preview.create;
  const existing = preview.existing;
  const rows = onlyProblems
    ? preview.rows.filter((row) => row.status === 'ERROR')
    : preview.rows;
  return (
    <Card>
      <CardHeader
        title="3. Check and confirm"
        description={
          existing
            ? `Already recorded, left as they are: ${plural(existing, 'value')}.`
            : undefined
        }
      />
      <CardBody className="flex flex-col gap-4">
        {preview.rows.length === 0 ? (
          <Alert tone="info">
            The sheet has no rows. Fill in the template and upload it again.
          </Alert>
        ) : preview.errors > 0 ? (
          <Alert tone="danger">
            {preview.errors === 1
              ? '1 row has a problem.'
              : `${preview.errors} rows have problems.`}{' '}
            Fix {preview.errors === 1 ? 'it' : 'them'} in the file and upload it
            again: nothing is added until every row is right.
          </Alert>
        ) : toAdd === 0 ? (
          <Alert tone="info">
            Everything in this file is already recorded.
          </Alert>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink">
              Ready to add {plural(toAdd, 'value')}.
            </p>
            <Button loading={adding} onClick={onAdd}>
              Add {plural(toAdd, 'value')}
            </Button>
          </div>
        )}
        {preview.errors > 0 && (
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={onlyProblems}
              onChange={(e) => setOnlyProblems(e.target.checked)}
            />
            Show only rows with problems
          </label>
        )}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-border text-xs tracking-wide text-ink-muted uppercase">
                <tr>
                  {['Row', 'Indicator', 'Date and value', 'Status'].map((h) => (
                    <th key={h} scope="col" className="py-2 pr-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => (
                  <tr key={row.row} className="align-top">
                    <td className="tabular py-2 pr-3 text-ink-muted">
                      {row.row}
                    </td>
                    <td className="py-2 pr-3 text-ink">
                      {row.indicator || '—'}
                    </td>
                    <td className="py-2 pr-3 text-ink-muted">
                      {row.details ?? '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone={STATUS[row.status].tone}>
                        {STATUS[row.status].label}
                      </Badge>
                      {row.problems.length > 0 && (
                        <ul className="mt-1 list-disc pl-4 text-xs text-danger">
                          {row.problems.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
