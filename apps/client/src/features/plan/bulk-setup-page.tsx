import {
  type ImportRow,
  type ImportSheet,
  type PlanImportPreview,
  type PlanImportResult,
  STRATEGY_EDITOR_ROLES,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { hasAnyRole } from '@/lib/access';
import { download, upload } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import { saveFile } from '@/lib/save-file';
import { countWords } from './import-words';

const PARENT_HEADING: Record<ImportSheet, string> = {
  Pillars: '',
  Objectives: 'Pillar',
  Initiatives: 'Objective',
  Tasks: 'Initiative',
};

const total = (counts: Record<ImportSheet, number>) =>
  Object.values(counts).reduce((a, b) => a + b, 0);

/**
 * Bulk set-up (ADR-041): the Strategy Office downloads a template, fills in
 * pillars, objectives, initiatives and tasks, and uploads it. SIMS checks
 * every row first; nothing is added until every row is right.
 */
export function BulkSetupPage() {
  const session = useSession();
  const allowed = hasAnyRole(session, STRATEGY_EDITOR_ROLES);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Plan"
        title="Bulk set-up"
        description="Add many pillars, objectives, initiatives and tasks at once from a spreadsheet, for example a plan the Board approved."
        actions={
          <Link
            to="/plan"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Back to the plan
          </Link>
        }
      />
      {allowed ? (
        <BulkSetup />
      ) : (
        <Card>
          <EmptyState
            title="For the Strategy Office"
            description="Only the Strategy Office and administrators set up the plan in bulk. Add objectives, initiatives and tasks one by one on the Plan page."
          />
        </Card>
      )}
    </div>
  );
}

type State =
  | { step: 'idle' }
  | { step: 'checking'; file: File }
  | { step: 'preview'; file: File; preview: PlanImportPreview }
  | { step: 'adding'; file: File; preview: PlanImportPreview }
  | { step: 'done'; result: PlanImportResult };

function BulkSetup() {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ step: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);

  const getTemplate = async () => {
    setTemplateBusy(true);
    setError(null);
    try {
      const file = await download('downloadPlanImportTemplate', {});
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
      const preview = await upload('previewPlanImport', {}, file);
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
      const result = await upload('applyPlanImport', {}, state.file);
      setState({ step: 'done', result });
      // The plan, the map and the register all changed.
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
          description="An Excel workbook with a sheet each for pillars, objectives, initiatives and tasks, and a “How to fill” sheet. Your current pillars are already filled in."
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
          {(state.step === 'checking' || preview) && (
            <span className="text-sm text-ink-muted">
              {state.step === 'checking'
                ? `Checking ${state.file.name}…`
                : state.step !== 'done' && 'file' in state
                  ? state.file.name
                  : null}
            </span>
          )}
        </CardBody>
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {state.step === 'done' && <Done result={state.result} />}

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

function Done({ result }: { result: PlanImportResult }) {
  const added = countWords(result.created);
  return (
    <Alert tone="success">
      {added ? `Added ${added}.` : 'Nothing new to add.'}
      {result.emailed > 0 &&
        ` ${result.emailed} ${result.emailed === 1 ? 'person' : 'people'} invited, not joined yet, ${result.emailed === 1 ? 'was' : 'were'} emailed about the work given to them.`}{' '}
      <Link to="/plan" className="font-medium underline underline-offset-4">
        See the plan
      </Link>
    </Alert>
  );
}

function Preview({
  preview,
  adding,
  onAdd,
}: {
  preview: PlanImportPreview;
  adding: boolean;
  onAdd: () => void;
}) {
  const [onlyProblems, setOnlyProblems] = useState(preview.errors > 0);
  const toAdd = total(preview.create);
  const existing = countWords(preview.existing);
  const sheets = preview.sheets.filter((sheet) => sheet.rows.length > 0);

  return (
    <Card>
      <CardHeader
        title="3. Check and confirm"
        description={
          existing
            ? `Already in the plan, left as they are: ${existing}.`
            : undefined
        }
      />
      <CardBody className="flex flex-col gap-4">
        {sheets.length === 0 ? (
          <Alert tone="info">
            The file has no rows. Fill in the template and upload it again.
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
            Everything in this file is already in the plan.
          </Alert>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink">
              Ready to add {countWords(preview.create)}.
            </p>
            <Button loading={adding} onClick={onAdd}>
              Add {toAdd} {toAdd === 1 ? 'item' : 'items'} to the plan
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

        {sheets.map((sheet) => {
          const rows = onlyProblems
            ? sheet.rows.filter((row) => row.status === 'ERROR')
            : sheet.rows;
          if (rows.length === 0) return null;
          return <SheetTable key={sheet.name} sheet={sheet.name} rows={rows} />;
        })}
      </CardBody>
    </Card>
  );
}

const STATUS: Record<
  ImportRow['status'],
  { label: string; tone: 'success' | 'neutral' | 'danger' }
> = {
  CREATE: { label: 'Will be added', tone: 'success' },
  EXISTS: { label: 'Already there', tone: 'neutral' },
  ERROR: { label: 'Problem', tone: 'danger' },
};

function SheetTable({
  sheet,
  rows,
}: {
  sheet: ImportSheet;
  rows: ImportRow[];
}) {
  const parent = PARENT_HEADING[sheet];
  const showOwner = sheet !== 'Pillars';
  const showDetails = sheet === 'Initiatives' || sheet === 'Tasks';
  return (
    <section aria-label={sheet} className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-semibold text-ink">{sheet}</h3>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border text-xs text-ink-muted">
          <tr>
            <th scope="col" className="py-2 pr-3 font-medium">
              Row
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              Name
            </th>
            {parent && (
              <th scope="col" className="py-2 pr-3 font-medium">
                {parent}
              </th>
            )}
            {showOwner && (
              <th scope="col" className="py-2 pr-3 font-medium">
                Owner
              </th>
            )}
            {showDetails && (
              <th scope="col" className="py-2 pr-3 font-medium">
                {sheet === 'Tasks' ? 'Due' : 'Dates · budget'}
              </th>
            )}
            <th scope="col" className="py-2 font-medium">
              Result
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.row}
              className="border-b border-border align-top last:border-0"
            >
              <td className="py-2 pr-3 text-ink-muted tabular-nums">
                {row.row}
              </td>
              <td className="py-2 pr-3 text-ink">{row.title || '—'}</td>
              {parent && (
                <td className="py-2 pr-3 text-ink-muted">
                  {row.parent ?? '—'}
                </td>
              )}
              {showOwner && (
                <td className="py-2 pr-3 text-ink-muted">{row.owner ?? '—'}</td>
              )}
              {showDetails && (
                <td className="py-2 pr-3 text-ink-muted">
                  {row.details?.replace(/^Due /, '') ?? '—'}
                </td>
              )}
              <td className="py-2">
                <Badge tone={STATUS[row.status].tone} dot>
                  {STATUS[row.status].label}
                </Badge>
                {row.problems.length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-xs text-danger">
                    {row.problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
