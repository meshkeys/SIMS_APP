import { BadRequestException } from '@nestjs/common';
import {
  IMPORT_MAX_ROWS,
  IMPORT_SHEETS,
  type ImportSheet,
} from '@sims/contracts';
import ExcelJS from 'exceljs';
import type {
  Cell,
  ImportInput,
  SheetRow,
} from '../../domain/strategy/plan-import.js';

/** Each sheet's columns, in order: header and width. */
const COLUMNS: Record<ImportSheet, [string, number][]> = {
  Pillars: [
    ['Pillar', 36],
    ['Description', 60],
  ],
  Objectives: [
    ['Pillar (name or code)', 30],
    ['Objective', 40],
    ['Description', 50],
    ['Owner email', 32],
  ],
  Initiatives: [
    ['Objective (name or code)', 30],
    ['Initiative', 40],
    ['Owner email', 32],
    ['Start date', 14],
    ['End date', 14],
    ['Budget', 16],
  ],
  Tasks: [
    ['Initiative (name or code)', 30],
    ['Task', 40],
    ['Owner email', 32],
    ['Due date', 14],
  ],
};

/** One example row per sheet, shown on "How to fill" (not in the data sheets). */
const EXAMPLES: [ImportSheet, string][] = [
  ['Pillars', 'Operational Excellence | Run the bank leaner and faster'],
  [
    'Objectives',
    'Operational Excellence | Cut cost-to-income to 45% | Leaner processes | head.of.ops@yourbank.example',
  ],
  [
    'Initiatives',
    'Cut cost-to-income to 45% | Shared services centre | owner@yourbank.example | 01 Jan 2027 | 30 Jun 2027 | 50,000,000',
  ],
  [
    'Tasks',
    'Shared services centre | Map the back-office processes | analyst@yourbank.example | 15 Feb 2027',
  ],
];

const HOW_TO = [
  ['How to fill this template'],
  [],
  [
    '1. One row per item. Fill the sheets in order: Pillars, Objectives, Initiatives, Tasks.',
  ],
  [
    '2. Pillars lists the pillars already in the plan. Add rows for new ones; leave the rest as they are.',
  ],
  [
    '3. Each row names the item it belongs to by its name or its code (e.g. P1, O1.2, OPS-004): one already in SIMS, or one on an earlier sheet of this file.',
  ],
  [
    '4. Owners are email addresses of people who have joined, or been invited. Invite people first (Administration → Invitations).',
  ],
  [
    '   An objective owner must have joined. Initiatives and tasks can go to someone invited: they get an email asking them to join and take the work.',
  ],
  ['5. Dates as dates (or 2027-06-30, or 30/06/2027). Budget as a number.'],
  [],
  [
    'Upload the file on the Plan page (Bulk set-up). SIMS checks every row first and shows what it will add, what is already there, and what is wrong.',
  ],
  [
    'Nothing is added until every row is right; then everything is added at once. Items already in the plan (same name in the same place) are left as they are.',
  ],
  [
    'Initiatives are added as drafts; tasks go under the initiative’s first milestone (a “Delivery” milestone is made when there is none).',
  ],
];

/** The template, with the plan's pillars filled in. */
export async function buildImportTemplate(
  pillars: { title: string; description: string | null }[],
  organisation: string,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SIMS';
  workbook.created = new Date();

  const howTo = workbook.addWorksheet('How to fill');
  howTo.getColumn(1).width = 120;
  HOW_TO.forEach((line, index) => {
    const cell = howTo.getCell(index + 1, 1);
    cell.value = line[0] ?? null;
    cell.alignment = { wrapText: true, vertical: 'top' };
  });
  howTo.getCell(1, 1).font = { bold: true, size: 14 };
  howTo.addRow([]);
  howTo.addRow([
    'Examples (one row on each sheet, columns separated by |):',
  ]).font = { bold: true };
  for (const [sheet, row] of EXAMPLES) howTo.addRow([`${sheet}:  ${row}`]);
  howTo.addRow([]);
  howTo.addRow([`Template for ${organisation}.`]).font = {
    color: { argb: 'FF5B6270' },
  };

  for (const name of IMPORT_SHEETS) {
    const sheet = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = COLUMNS[name].map(([header, width]) => ({
      header,
      width,
    }));
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1F3A5F' },
    };
    if (name === 'Pillars')
      for (const p of pillars) sheet.addRow([p.title, p.description]);
    COLUMNS[name].forEach(([header], index) => {
      const column = sheet.getColumn(index + 1);
      if (/date/i.test(header)) column.numFmt = 'dd mmm yyyy';
      if (header === 'Budget') column.numFmt = '#,##0';
    });
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** A cell as text, a number or a date, whatever Excel stored it as. */
export function cellValue(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    if ('result' in value) return cellValue(value.result as ExcelJS.CellValue);
    if ('richText' in value)
      return value.richText.map((part) => part.text).join('');
    // Emails often become links: their text is the address.
    if ('text' in value) return cellValue(value.text as ExcelJS.CellValue);
    if ('error' in value) return null;
  }
  return null;
}

/** Reads the four data sheets; rows with nothing in them are skipped. */
export async function readImportWorkbook(buffer: Buffer): Promise<ImportInput> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException({
      code: 'IMPORT_UNREADABLE',
      message:
        'That file could not be read. Upload the template as an Excel workbook (.xlsx).',
    });
  }
  const byName = new Map(
    workbook.worksheets.map((sheet) => [
      sheet.name.trim().toLowerCase(),
      sheet,
    ]),
  );
  if (!IMPORT_SHEETS.some((name) => byName.has(name.toLowerCase()))) {
    throw new BadRequestException({
      code: 'IMPORT_NOT_TEMPLATE',
      message:
        'This is not the bulk set-up template: it needs sheets named Pillars, Objectives, Initiatives and Tasks. Download the template and fill that in.',
    });
  }

  const input = {} as ImportInput;
  for (const name of IMPORT_SHEETS) {
    const sheet = byName.get(name.toLowerCase());
    const rows: SheetRow[] = [];
    const width = COLUMNS[name].length;
    sheet?.eachRow({ includeEmpty: false }, (row, number) => {
      if (number === 1) return;
      const cells = Array.from({ length: width }, (_, index) => {
        const value = cellValue(row.getCell(index + 1).value);
        return typeof value === 'string' && value.trim() === '' ? null : value;
      });
      if (cells.some((cell) => cell !== null))
        rows.push({ row: number, cells });
    });
    if (rows.length > IMPORT_MAX_ROWS) {
      throw new BadRequestException({
        code: 'IMPORT_TOO_LARGE',
        message: `The ${name} sheet has ${rows.length} rows; upload at most ${IMPORT_MAX_ROWS} at a time.`,
      });
    }
    input[name] = rows;
  }
  return input;
}
