import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  type BudgetImportPreview,
  type BudgetImportResult,
  IMPORT_MAX_ROWS,
} from '@sims/contracts';
import ExcelJS from 'exceljs';
import { toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  BUDGET_IMPORT_COLUMNS,
  budgetImport,
  RESOURCE_TYPE_WORDS,
} from '../../domain/projects/budget-import.js';
import { isClosed } from '../../domain/projects/project-access.js';
import {
  budgetedTotal,
  canEditBudget,
} from '../../domain/projects/project-budget.js';
import type { SheetRow } from '../../domain/strategy/plan-import.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { toDate } from '../delivery/write-access.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { cellValue } from '../strategy/plan-import-workbook.js';
import { loadBudgetProject } from './project-budget.service.js';
import {
  alertDeciders,
  loadRouting,
  routeRequest,
} from './resource-routing.js';

const SHEET = 'Budget and resources';
const WIDTHS = [18, 26, 34, 16, 10, 22, 18, 16, 24, 44];

const HOW_TO = [
  'How to fill this budget and resources sheet',
  '',
  '1. One row per budget line or per resource the project needs. Write Budget or Resource in the first column.',
  '2. Budget rows: the category (e.g. Staffing, Technology, Premises), the amount budgeted, and what has been spent so far if anything.',
  '3. Resource rows: what is needed, its type, how many, the total cost, when it is needed, and the workstream it is for. Name a budget category to say which budget pays for it.',
  `4. Resource types: ${Object.values(RESOURCE_TYPE_WORDS).join(', ')}.`,
  '5. Amounts as numbers (50000000 or 50,000,000). Dates as dates (or 2027-06-30, or 30/06/2027).',
  '',
  'Resources are added as requests waiting for the Strategy Office to approve or decline. Budget lines and resources already in the project (same name) are left as they are.',
  'Upload the file on the project’s Budget & resources tab. Nothing is added until every row is right; then everything is added at once.',
];

/** Budget lines and resource requests from one sheet (ADR-048). */
@Injectable()
export class BudgetImportService {
  constructor(private readonly db: TenantPrismaService) {}

  async template(
    caller: AuthContext,
    projectId: string,
  ): Promise<{ fileName: string; content: Buffer }> {
    const project = await this.db.transaction((tx) =>
      this.planned(tx, caller, projectId),
    );
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SIMS';
    workbook.created = new Date();
    const howTo = workbook.addWorksheet('How to fill');
    howTo.getColumn(1).width = 120;
    HOW_TO.forEach((line, index) => {
      const cell = howTo.getCell(index + 1, 1);
      cell.value = line || null;
      cell.alignment = { wrapText: true, vertical: 'top' };
    });
    howTo.getCell(1, 1).font = { bold: true, size: 14 };
    howTo.addRow([]);
    howTo.addRow(['Example rows (columns separated by |):']).font = {
      bold: true,
    };
    howTo.addRow([
      'Budget | Staffing |  |  |  | 60,000,000 | 5,000,000 |  |  | Salaries for the first year',
    ]);
    howTo.addRow([
      'Resource | Staffing | Branch managers | People | 4 | 24,000,000 |  | 31/03/2027 | Human Resources | One for each new branch',
    ]);
    if (project.workstreams.length) {
      howTo.addRow([]);
      howTo.addRow(['This project’s workstreams:']).font = { bold: true };
      howTo.addRow([project.workstreams.map((w) => w.name).join(', ')]);
    }
    howTo.addRow([]);
    howTo.addRow([`Template for ${project.code} · ${project.name}.`]).font = {
      color: { argb: 'FF5B6270' },
    };

    const sheet = workbook.addWorksheet(SHEET, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = BUDGET_IMPORT_COLUMNS.map((header, index) => ({
      header,
      width: WIDTHS[index],
    }));
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1B3A66' },
    };
    for (const line of project.budgetLines)
      sheet.addRow([
        'Budget',
        line.category,
        null,
        null,
        null,
        toNumber(line.budgeted),
        toNumber(line.spent),
        null,
        null,
        line.description,
      ]);
    [6, 7].forEach((n) => (sheet.getColumn(n).numFmt = '#,##0'));
    sheet.getColumn(8).numFmt = 'dd mmm yyyy';
    // A drop-down for the row type and the resource type.
    for (let r = 2; r <= 500; r++) {
      sheet.getCell(r, 1).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Budget,Resource"'],
      };
      sheet.getCell(r, 4).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${Object.values(RESOURCE_TYPE_WORDS).join(',')}"`],
      };
    }
    return {
      fileName: `SIMS ${project.code} budget and resources.xlsx`,
      content: Buffer.from(await workbook.xlsx.writeBuffer()),
    };
  }

  async preview(
    caller: AuthContext,
    projectId: string,
    file: IncomingFile | undefined,
  ): Promise<BudgetImportPreview> {
    const rows = await this.read(file);
    return this.db.transaction(async (tx) => {
      const project = await this.planned(tx, caller, projectId);
      return budgetImport(rows, await this.context(tx, project)).preview;
    });
  }

  async apply(
    caller: AuthContext,
    projectId: string,
    file: IncomingFile | undefined,
  ): Promise<BudgetImportResult> {
    const rows = await this.read(file);
    const created = await this.db.transaction(
      async (tx) => {
        const project = await this.planned(tx, caller, projectId);
        const { preview, operations } = budgetImport(
          rows,
          await this.context(tx, project),
        );
        if (preview.errors > 0)
          throw new UnprocessableEntityException({
            code: 'IMPORT_HAS_ERRORS',
            message: `${preview.errors} ${preview.errors === 1 ? 'row has a problem' : 'rows have problems'}. Fix them and upload again; nothing was added.`,
          });
        const organisationId = TenantContext.require().organisationId;
        const newIds = new Map<string, string>();
        let order = project.budgetLines.length;
        for (const line of operations.lines) {
          const id = uuidv7();
          newIds.set(line.key, id);
          await tx.projectBudgetLine.create({
            data: {
              id,
              organisationId,
              projectId,
              category: line.category,
              description: line.description,
              budgeted: line.budgeted,
              spent: line.spent,
              sortOrder: order++,
            },
          });
        }
        // Each request goes to whoever decides it at the new budget (ADR-079).
        const budget = budgetedTotal([
          ...project.budgetLines.map((l) => ({
            budgeted: toNumber(l.budgeted),
          })),
          ...operations.lines,
        ]);
        const routing =
          operations.resources.length > 0
            ? await loadRouting(tx, project.approverId)
            : null;
        for (const r of operations.resources) {
          const id = uuidv7();
          const route = routeRequest(routing!, {
            requestedById: caller.membershipId,
            cost: r.estimatedCost,
            budget,
          });
          await tx.projectResource.create({
            data: {
              id,
              organisationId,
              projectId,
              name: r.name,
              type: r.type,
              quantity: r.quantity,
              estimatedCost: r.estimatedCost,
              neededBy: toDate(r.neededBy),
              justification: r.justification,
              workstreamId: r.workstreamId,
              budgetLineId: r.budgetLine
                ? 'existingId' in r.budgetLine
                  ? r.budgetLine.existingId
                  : newIds.get(r.budgetLine.newKey)!
                : null,
              requestedById: caller.membershipId,
              ...route,
            },
          });
          await alertDeciders(
            tx,
            { id, name: r.name, project },
            route,
            routing!,
            'asked for it',
            caller.membershipId,
          );
        }
        const counts = {
          lines: operations.lines.length,
          resources: operations.resources.length,
        };
        await recordAudit(tx, {
          action: 'BUDGET_IMPORTED',
          entityType: 'Project',
          entityId: projectId,
          after: { created: counts, skipped: preview.existing },
        });
        return counts;
      },
      { timeout: 120_000 },
    );
    return { created };
  }

  private async read(file: IncomingFile | undefined): Promise<SheetRow[]> {
    if (!file)
      throw new BadRequestException({
        code: 'UPLOAD_INVALID',
        message: 'Choose the filled-in template to upload.',
      });
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file.buffer as unknown as ArrayBuffer);
    } catch {
      throw new BadRequestException({
        code: 'IMPORT_UNREADABLE',
        message:
          'That file could not be read. Upload the template as an Excel workbook (.xlsx).',
      });
    }
    const sheet = workbook.worksheets.find(
      (s) => s.name.trim().toLowerCase() === SHEET.toLowerCase(),
    );
    if (!sheet)
      throw new BadRequestException({
        code: 'IMPORT_NOT_TEMPLATE',
        message: `This is not the budget and resources template: it needs a sheet named ${SHEET}. Download the template and fill that in.`,
      });
    const rows: SheetRow[] = [];
    const width = BUDGET_IMPORT_COLUMNS.length;
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      if (number === 1) return;
      const cells = Array.from({ length: width }, (_, index) => {
        const value = cellValue(row.getCell(index + 1).value);
        return typeof value === 'string' && value.trim() === '' ? null : value;
      });
      if (cells.some((cell) => cell !== null))
        rows.push({ row: number, cells });
    });
    if (rows.length > IMPORT_MAX_ROWS)
      throw new BadRequestException({
        code: 'IMPORT_TOO_LARGE',
        message: `The sheet has ${rows.length} rows; upload at most ${IMPORT_MAX_ROWS} at a time.`,
      });
    return rows;
  }

  /** The project, if the caller keeps its budget (owner or Strategy Office). */
  private async planned(
    tx: TenantTransactionClient,
    caller: AuthContext,
    projectId: string,
  ) {
    const project = await loadBudgetProject(tx, caller, projectId);
    if (isClosed(project.status) || !canEditBudget(caller, project))
      throw new ForbiddenException({
        code: 'NOT_ALLOWED',
        message: isClosed(project.status)
          ? 'This project is completed or cancelled. Reopen it to add to its budget.'
          : 'Only the Strategy Office and the project’s owner upload its budget and resources.',
      });
    return project;
  }

  private async context(
    tx: TenantTransactionClient,
    project: Awaited<ReturnType<BudgetImportService['planned']>>,
  ) {
    const organisation = await tx.organisation.findUniqueOrThrow({
      where: { id: TenantContext.require().organisationId },
      select: { currency: true },
    });
    const formatter = new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: organisation.currency,
      maximumFractionDigits: 0,
    });
    return {
      lines: project.budgetLines.map((l) => ({
        id: l.id,
        category: l.category,
      })),
      resources: project.resources.map((r) => ({ name: r.name })),
      workstreams: project.workstreams.map((w) => ({ id: w.id, name: w.name })),
      format: (amount: number) => formatter.format(amount),
    };
  }
}
