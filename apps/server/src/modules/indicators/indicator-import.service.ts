import {
  BadRequestException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  IMPORT_MAX_ROWS,
  INDICATOR_CATEGORY_LABELS,
  type IndicatorCategory,
  type IndicatorImportPreview,
  type IndicatorImportResult,
} from '@sims/contracts';
import ExcelJS from 'exceljs';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  INDICATOR_IMPORT_COLUMNS,
  indicatorImport,
} from '../../domain/indicators/indicators.js';
import { localClock } from '../../domain/reminders/schedule.js';
import type { SheetRow } from '../../domain/strategy/plan-import.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { AssumptionsService } from './assumptions.service.js';
import { cellValue } from '../strategy/plan-import-workbook.js';

const SHEET = 'Indicator values';
const WIDTHS = [52, 22, 16, 50];

const HOW_TO = [
  'How to fill this indicator values sheet',
  '',
  '1. One row per value: the indicator, the date the value is for, and the value.',
  '2. Name the indicator exactly as it is in SIMS. The drop-down lists them.',
  '3. The date the value is for: the day for daily figures, the last day of the month for monthly ones (30/11/2026 for November), the last day of the quarter for quarterly ones, and the day of the decision for a policy rate.',
  '4. Values as numbers: 34.6 for 34.6%, 1520.50 or 1,520.50 for a rate. Use a minus sign for a fall, e.g. -0.4.',
  '5. Copy the figure from the source named for each indicator, and say where in the note if it helps others check it.',
  '',
  'A value already in SIMS for the same indicator and date is left as it is. If the sheet gives a different one, the row is shown as a problem: correct it on the indicator’s page.',
  'Upload the file on Market indicators → Upload values. Nothing is added until every row is right; then everything is added at once.',
];

/** Indicator values from one sheet (slice 51a, ADR-056). */
@Injectable()
export class IndicatorImportService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly assumptions: AssumptionsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async template(): Promise<{ fileName: string; content: Buffer }> {
    const indicators = await this.db.transaction((tx) =>
      tx.indicator.findMany({
        where: { archivedAt: null },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
        select: { name: true, unit: true, category: true, source: true },
      }),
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
    howTo.addRow(['Your indicators (unit · source):']).font = { bold: true };
    for (const i of indicators)
      howTo.addRow([
        `${i.name} — ${i.unit} · ${INDICATOR_CATEGORY_LABELS[i.category as IndicatorCategory]}${i.source ? ` · ${i.source}` : ''}`,
      ]);
    if (indicators.length === 0)
      howTo.addRow([
        'There are no indicators yet. Add them on Market indicators first.',
      ]);

    // The names for the drop-down, on a sheet of their own.
    const names = workbook.addWorksheet('Indicators', { state: 'hidden' });
    indicators.forEach((i, index) => (names.getCell(index + 1, 1).value = i.name));

    const sheet = workbook.addWorksheet(SHEET, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = INDICATOR_IMPORT_COLUMNS.map((header, index) => ({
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
    sheet.getColumn(2).numFmt = 'dd mmm yyyy';
    sheet.getColumn(3).numFmt = '#,##0.######';
    if (indicators.length > 0) {
      for (let r = 2; r <= 1000; r++) {
        sheet.getCell(r, 1).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`Indicators!$A$1:$A$${indicators.length}`],
        };
      }
    }
    return {
      fileName: 'SIMS indicator values.xlsx',
      content: Buffer.from(await workbook.xlsx.writeBuffer()),
    };
  }

  async preview(file: IncomingFile | undefined): Promise<IndicatorImportPreview> {
    const rows = await this.read(file);
    return this.db.transaction(
      async (tx) => indicatorImport(rows, await this.context(tx)).preview,
    );
  }

  async apply(
    caller: AuthContext,
    file: IncomingFile | undefined,
  ): Promise<IndicatorImportResult> {
    const rows = await this.read(file);
    const created = await this.db.transaction(
      async (tx) => {
        const { preview, values } = indicatorImport(rows, await this.context(tx));
        if (preview.errors > 0)
          throw new UnprocessableEntityException({
            code: 'IMPORT_HAS_ERRORS',
            message: `${preview.errors} ${preview.errors === 1 ? 'row has a problem' : 'rows have problems'}. Fix them and upload again; nothing was added.`,
          });
        const organisationId = TenantContext.require().organisationId;
        if (values.length > 0) {
          await tx.indicatorValue.createMany({
            data: values.map((v) => ({
              id: uuidv7(),
              organisationId,
              indicatorId: v.indicatorId,
              date: new Date(`${v.date}T00:00:00Z`),
              value: v.value,
              note: v.note,
              recordedById: caller.membershipId,
            })),
          });
        }
        await recordAudit(tx, {
          action: 'INDICATOR_VALUES_IMPORTED',
          entityType: 'Indicator',
          entityId: organisationId,
          after: { created: values.length, skipped: preview.existing },
        });
        for (const indicatorId of new Set(values.map((v) => v.indicatorId)))
          await this.assumptions.checkIndicator(tx, indicatorId, 'uploaded values');
        return values.length;
      },
      { timeout: 120_000 },
    );
    return { created };
  }

  private async context(tx: TenantTransactionClient) {
    const organisation = await tx.organisation.findUniqueOrThrow({
      where: { id: TenantContext.require().organisationId },
      select: { timezone: true },
    });
    const indicators = await tx.indicator.findMany({
      where: { archivedAt: null },
      select: {
        id: true,
        name: true,
        unit: true,
        values: { select: { date: true, value: true } },
      },
    });
    return {
      indicators: indicators.map((i) => ({
        id: i.id,
        name: i.name,
        unit: i.unit,
        values: new Map(
          i.values.map((v) => [toIsoDate(v.date), toNumber(v.value)]),
        ),
      })),
      today: localClock(this.clock.now(), organisation.timezone).date,
    };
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
        message: `This is not the indicator values template: it needs a sheet named ${SHEET}. Download the template and fill that in.`,
      });
    const rows: SheetRow[] = [];
    const width = INDICATOR_IMPORT_COLUMNS.length;
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      if (number === 1) return;
      const cells = Array.from({ length: width }, (_, index) => {
        const value = cellValue(row.getCell(index + 1).value);
        return typeof value === 'string' && value.trim() === '' ? null : value;
      });
      if (cells.some((cell) => cell !== null)) rows.push({ row: number, cells });
    });
    if (rows.length > IMPORT_MAX_ROWS)
      throw new BadRequestException({
        code: 'IMPORT_TOO_LARGE',
        message: `The sheet has ${rows.length} rows; upload at most ${IMPORT_MAX_ROWS} at a time.`,
      });
    return rows;
  }
}
