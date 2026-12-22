import { BadRequestException } from '@nestjs/common';
import { IMPORT_MAX_ROWS } from '@sims/contracts';
import ExcelJS from 'exceljs';
import { PROJECT_IMPORT_COLUMNS } from '../../domain/projects/project-import.js';
import type { SheetRow } from '../../domain/strategy/plan-import.js';
import { cellValue } from '../strategy/plan-import-workbook.js';

const SHEET = 'Tasks';
const WIDTHS = [32, 30, 44, 30, 14, 14, 18, 50];

const HOW_TO = [
  'How to fill this project plan',
  '',
  '1. One row per task. Name the workstream it belongs to in the first column: a department (as in Administration → Departments) or any team.',
  '2. A workstream that does not exist yet is added. When its name is a department’s, it is linked to that department.',
  '3. The workstream lead is the email of someone who has joined. Give it once, on any row of that workstream.',
  '4. The assignee is the email of someone who has joined or been invited. Someone invited gets an email asking them to join and take the task.',
  '5. Dates as dates (or 2027-06-30, or 30/06/2027). Key milestone: yes for the dates the whole project watches; leave empty otherwise.',
  '6. A row with only a workstream (and its lead) adds the workstream with no tasks yet.',
  '',
  'Upload the file on the project page (Bulk upload). SIMS checks every row first and shows what it will add, what is already there and what is wrong.',
  'Nothing is added until every row is right; then everything is added at once. Tasks already in a workstream (same name) are left as they are.',
];

/** The template, with the project's workstreams filled in. */
export async function buildProjectTemplate(project: {
  code: string;
  name: string;
  workstreams: { name: string; leadEmail: string | null }[];
  departments: string[];
}): Promise<Buffer> {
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
  howTo.addRow(['Example row (columns separated by |):']).font = { bold: true };
  howTo.addRow([
    'Finance | head.finance@yourcompany.example | Open the business bank accounts | analyst@yourcompany.example | 01/02/2027 | 28/02/2027 | yes | Needs board resolution',
  ]);
  if (project.departments.length) {
    howTo.addRow([]);
    howTo.addRow(['Departments in SIMS:']).font = { bold: true };
    howTo.addRow([project.departments.join(', ')]);
  }
  howTo.addRow([]);
  howTo.addRow([`Template for ${project.code} · ${project.name}.`]).font = {
    color: { argb: 'FF5B6270' },
  };

  const sheet = workbook.addWorksheet(SHEET, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = PROJECT_IMPORT_COLUMNS.map((header, index) => ({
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
  for (const w of project.workstreams) sheet.addRow([w.name, w.leadEmail]);
  [5, 6].forEach((n) => (sheet.getColumn(n).numFmt = 'dd mmm yyyy'));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Reads the Tasks sheet; rows with nothing in them are skipped. */
export async function readProjectWorkbook(buffer: Buffer): Promise<SheetRow[]> {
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
  const sheet = workbook.worksheets.find(
    (s) => s.name.trim().toLowerCase() === SHEET.toLowerCase(),
  );
  if (!sheet) {
    throw new BadRequestException({
      code: 'IMPORT_NOT_TEMPLATE',
      message:
        'This is not the project plan template: it needs a sheet named Tasks. Download the template and fill that in.',
    });
  }
  const rows: SheetRow[] = [];
  const width = PROJECT_IMPORT_COLUMNS.length;
  sheet.eachRow({ includeEmpty: false }, (row, number) => {
    if (number === 1) return;
    const cells = Array.from({ length: width }, (_, index) => {
      const value = cellValue(row.getCell(index + 1).value);
      return typeof value === 'string' && value.trim() === '' ? null : value;
    });
    if (cells.some((cell) => cell !== null)) rows.push({ row: number, cells });
  });
  if (rows.length > IMPORT_MAX_ROWS) {
    throw new BadRequestException({
      code: 'IMPORT_TOO_LARGE',
      message: `The sheet has ${rows.length} rows; upload at most ${IMPORT_MAX_ROWS} at a time.`,
    });
  }
  return rows;
}
