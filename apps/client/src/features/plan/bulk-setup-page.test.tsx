import {
  type PlanImportPreview,
  planImportPreviewSchema,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';
import { countWords } from './import-words';

const counts = (p = 0, o = 0, i = 0, t = 0) => ({
  Pillars: p,
  Objectives: o,
  Initiatives: i,
  Tasks: t,
});

const CLEAN: PlanImportPreview = {
  sheets: [
    {
      name: 'Pillars',
      rows: [
        {
          row: 2,
          title: 'Customer Growth',
          parent: null,
          owner: null,
          details: null,
          status: 'EXISTS',
          problems: [],
        },
        {
          row: 3,
          title: 'Sustainable Finance',
          parent: null,
          owner: null,
          details: null,
          status: 'CREATE',
          problems: [],
        },
      ],
    },
    { name: 'Objectives', rows: [] },
    {
      name: 'Initiatives',
      rows: [
        {
          row: 2,
          title: 'Green SME loans',
          parent: 'Grow green lending',
          owner: 'Ngozi Eze (invited)',
          details: '1 Jan 2027 – 30 Jun 2027 · 25,000,000',
          status: 'CREATE',
          problems: [],
        },
      ],
    },
    { name: 'Tasks', rows: [] },
  ],
  create: counts(1, 0, 1, 0),
  existing: counts(1),
  errors: 0,
};

const WITH_ERRORS: PlanImportPreview = {
  ...CLEAN,
  sheets: CLEAN.sheets.map((sheet) =>
    sheet.name === 'Initiatives'
      ? {
          ...sheet,
          rows: [
            {
              ...sheet.rows[0]!,
              status: 'ERROR' as const,
              problems: ['The end date is before the start date.'],
            },
          ],
        }
      : sheet,
  ),
  create: counts(1),
  errors: 1,
};

function renderBulk(preview: PlanImportPreview) {
  setSession(null);
  window.history.replaceState(null, '', '/plan/bulk');
  const sent: string[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'POST /api/v1/plans/current/import/preview': (init) => {
        sent.push(
          `preview ${((init.body as FormData).get('file') as File).name}`,
        );
        return json(200, preview);
      },
      'POST /api/v1/plans/current/import': (init) => {
        sent.push(
          `apply ${((init.body as FormData).get('file') as File).name}`,
        );
        return json(201, { created: preview.create, emailed: 1 });
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

const xlsx = new File(['PK'], 'plan.xlsx', {
  type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
});

describe('Bulk set-up', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(planImportPreviewSchema.safeParse(CLEAN).success).toBe(true);
    expect(planImportPreviewSchema.safeParse(WITH_ERRORS).success).toBe(true);
  });

  it('says counts in words', () => {
    expect(countWords(counts(1, 2, 0, 3))).toBe(
      '1 pillar, 2 objectives and 3 tasks',
    );
    expect(countWords(counts(0, 0, 1))).toBe('1 initiative');
    expect(countWords(counts())).toBe('');
  });

  it('previews the file, then adds it when every row is right', async () => {
    const { user, sent, container } = renderBulk(CLEAN);
    expect(
      await screen.findByRole('heading', { name: '1. Download the template' }),
    ).toBeVisible();

    await user.upload(
      container.querySelector<HTMLInputElement>('input[type="file"]')!,
      xlsx,
    );
    const initiatives = await screen.findByRole('region', {
      name: 'Initiatives',
    });
    expect(within(initiatives).getByText('Ngozi Eze (invited)')).toBeVisible();
    expect(
      screen.getByText('Already in the plan, left as they are: 1 pillar.'),
    ).toBeVisible();
    expect(
      screen.getByText('Ready to add 1 pillar and 1 initiative.'),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(
      screen.getByRole('button', { name: 'Add 2 items to the plan' }),
    );
    expect(
      await screen.findByText(/Added 1 pillar and 1 initiative\./),
    ).toBeVisible();
    expect(
      screen.getByText(/1 person invited, not joined yet, was emailed/),
    ).toBeVisible();
    expect(sent).toEqual(['preview plan.xlsx', 'apply plan.xlsx']);
  });

  it('lists the problems and offers no way to add while any row is wrong', async () => {
    const { user, container } = renderBulk(WITH_ERRORS);
    await screen.findByRole('heading', {
      name: '2. Upload the filled-in template',
    });
    await user.upload(
      container.querySelector<HTMLInputElement>('input[type="file"]')!,
      xlsx,
    );
    expect(await screen.findByText(/1 row has a problem\./)).toBeVisible();
    expect(
      screen.getByText('The end date is before the start date.'),
    ).toBeVisible();
    // Only the rows with problems at first.
    expect(screen.queryByRole('region', { name: 'Pillars' })).toBeNull();
    expect(screen.queryByRole('button', { name: /to the plan/ })).toBeNull();

    await user.click(screen.getByLabelText('Show only rows with problems'));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Pillars' })).toBeVisible(),
    );
  });
});
