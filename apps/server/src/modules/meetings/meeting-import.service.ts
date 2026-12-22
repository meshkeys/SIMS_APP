import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  IMPORT_MAX_ROWS,
  type MeetingImportPreview,
  type MeetingImportResult,
} from '@sims/contracts';
import ExcelJS from 'exceljs';
import { toIsoDate } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  MEETING_IMPORT_COLUMNS,
  type MeetingImportContext,
  meetingImport,
} from '../../domain/meetings/meeting-import.js';
import type {
  ImportPerson,
  SheetRow,
} from '../../domain/strategy/plan-import.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { toDate } from '../delivery/write-access.js';
import type { IncomingFile } from '../documents/documents.service.js';
import type { RequestedWork } from '../invitations/work-request-email.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { cellValue } from '../strategy/plan-import-workbook.js';
import {
  MEETING_ENTITY,
  meetingLabel,
  projectsVisibleTo,
} from './meetings.service.js';

type WorkItem = Extract<RequestedWork, { kind: 'SEVERAL' }>['items'][number];

const SHEET = 'Meetings';
const WIDTHS = [30, 14, 11, 11, 24, 28, 40, 18, 34, 28, 16, 44];

const HOW_TO = [
  'How to fill this meetings sheet',
  '',
  '1. One row per meeting, and one more row per action item from it. Put the meeting’s title on every row; its date, times, place, chair, attendees and agenda on its first row only.',
  '2. Later rows of the same meeting may leave the date empty. Attendees may be spread over several rows.',
  '3. Chair and attendees: the email addresses of people who have joined SIMS (separate attendees with commas). The chair is you if left empty.',
  '4. Project code: only if the meeting is about a project you can see (for example PRJ-001). Leave it empty for anything else, such as a committee.',
  '5. Action given to: someone who has joined or been invited (they are emailed when they have not joined yet).',
  '6. Dates as dates (or 2027-06-30, or 30/06/2027). Times as times (09:30, 2pm).',
  '',
  'A meeting you already run (same title and date) is left as it is; new action items for it are added. Each person given an action item sees it in My work.',
  'Only the people named in a meeting see it. Upload the file from the Meetings page. Nothing is added until every row is right; then everything is added at once.',
];

/** Meetings and their action items from one sheet (ADR-049). */
@Injectable()
export class MeetingImportService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly workRequests: WorkRequestsService,
  ) {}

  async template(): Promise<{ fileName: string; content: Buffer }> {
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
      'Year-end party committee | 03/11/2027 | 16:00 | 17:00 | Board room | funmi@example.com | kemi@example.com, tunde@example.com |  |  |  |  | Venue, budget, guest list',
    ]);
    howTo.addRow([
      'Year-end party committee |  |  |  |  |  |  |  | Get three venue quotes | kemi@example.com | 10/11/2027 | Within 15 minutes of the office',
    ]);
    howTo.addRow([
      'Branch launch review | 05/11/2027 | 09:00 | 10:00 | Teams link | tunde@example.com | kemi@example.com | PRJ-001 | Confirm the opening date | tunde@example.com | 12/11/2027 |',
    ]);

    const sheet = workbook.addWorksheet(SHEET, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = MEETING_IMPORT_COLUMNS.map((header, index) => ({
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
    header.alignment = { wrapText: true, vertical: 'top' };
    [2, 11].forEach((n) => (sheet.getColumn(n).numFmt = 'dd mmm yyyy'));
    [3, 4].forEach((n) => (sheet.getColumn(n).numFmt = 'hh:mm'));
    return {
      fileName: 'SIMS meetings.xlsx',
      content: Buffer.from(await workbook.xlsx.writeBuffer()),
    };
  }

  async preview(
    caller: AuthContext,
    file: IncomingFile | undefined,
  ): Promise<MeetingImportPreview> {
    const rows = await this.read(file);
    return this.db.transaction(
      async (tx) => meetingImport(rows, await this.context(tx, caller)).preview,
    );
  }

  async apply(
    caller: AuthContext,
    file: IncomingFile | undefined,
  ): Promise<MeetingImportResult> {
    const rows = await this.read(file);
    const requests = new Map<string, WorkItem[]>();
    const created = await this.db.transaction(
      async (tx) => {
        const context = await this.context(tx, caller);
        const { preview, operations } = meetingImport(rows, context);
        if (preview.errors > 0)
          throw new UnprocessableEntityException({
            code: 'IMPORT_HAS_ERRORS',
            message: `${preview.errors} ${preview.errors === 1 ? 'row has a problem' : 'rows have problems'}. Fix them and upload again; nothing was added.`,
          });
        const organisationId = TenantContext.require().organisationId;
        const newIds = new Map<string, string>();
        const labels = new Map(
          context.meetings.map((m) => [
            m.id,
            meetingLabel(m.title, toDate(m.meetingDate)!),
          ]),
        );
        const order = new Map(context.meetingActionCounts);
        for (const m of operations.meetings) {
          const id = uuidv7();
          newIds.set(m.key, id);
          labels.set(id, meetingLabel(m.title, toDate(m.meetingDate)!));
          await tx.meeting.create({
            data: {
              id,
              organisationId,
              projectId: m.projectId,
              title: m.title,
              meetingDate: toDate(m.meetingDate)!,
              startTime: m.startTime,
              endTime: m.endTime,
              location: m.location,
              agenda: m.agenda,
              chairId: m.chairId,
              createdById: caller.membershipId,
              attendees: {
                create: m.attendeeIds.map((membershipId) => ({
                  id: uuidv7(),
                  membershipId,
                })),
              },
            },
          });
        }
        for (const a of operations.actions) {
          const meetingId =
            'existingId' in a.meeting
              ? a.meeting.existingId
              : newIds.get(a.meeting.newKey)!;
          const sortOrder = order.get(meetingId) ?? 0;
          order.set(meetingId, sortOrder + 1);
          await tx.meetingAction.create({
            data: {
              id: uuidv7(),
              organisationId,
              meetingId,
              title: a.title,
              notes: a.notes,
              assigneeId: a.assignee.memberId,
              assigneeInvitationId: a.assignee.invitationId,
              dueDate: toDate(a.dueDate),
              sortOrder,
            },
          });
          if (a.assignee.invitationId) {
            const list = requests.get(a.assignee.invitationId) ?? [];
            list.push({
              kind: 'ACTION',
              label: `${a.title} (from ${labels.get(meetingId)})`,
              dueDate: toDate(a.dueDate) ?? null,
            });
            requests.set(a.assignee.invitationId, list);
          }
        }
        const counts = {
          meetings: operations.meetings.length,
          actions: operations.actions.length,
        };
        await recordAudit(tx, {
          action: 'MEETINGS_IMPORTED',
          entityType: MEETING_ENTITY,
          entityId: caller.membershipId,
          after: { created: counts, skipped: preview.existing },
        });
        return counts;
      },
      { timeout: 120_000 },
    );

    // After commit: one email per person invited, listing all their action items.
    let emailed = 0;
    for (const [invitationId, items] of requests) {
      if (
        await this.workRequests.send(caller, invitationId, {
          kind: 'SEVERAL',
          items,
        })
      )
        emailed++;
    }
    return { created, emailed };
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
        message: `This is not the meetings template: it needs a sheet named ${SHEET}. Download the template and fill that in.`,
      });
    const rows: SheetRow[] = [];
    const width = MEETING_IMPORT_COLUMNS.length;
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

  private async context(
    tx: TenantTransactionClient,
    caller: AuthContext,
  ): Promise<
    MeetingImportContext & { meetingActionCounts: Map<string, number> }
  > {
    // One after another: a transaction runs one query at a time.
    const members = await tx.membership.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, user: { select: { email: true, name: true } } },
    });
    const invitations = await tx.invitation.findMany({
      where: {
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, email: true, name: true },
    });
    const people = new Map<string, ImportPerson>();
    for (const i of invitations)
      people.set(i.email.toLowerCase(), {
        kind: 'INVITEE',
        id: i.id,
        name: i.name ?? i.email,
      });
    for (const m of members)
      people.set(m.user.email.toLowerCase(), {
        kind: 'MEMBER',
        id: m.id,
        name: m.user.name,
      });
    // Rows may add action items only to meetings the uploader runs.
    const meetings = await tx.meeting.findMany({
      where: {
        OR: [
          { chairId: caller.membershipId },
          { createdById: caller.membershipId },
        ],
      },
      select: {
        id: true,
        title: true,
        meetingDate: true,
        actions: { select: { title: true } },
      },
    });
    const projects = await tx.project.findMany({
      where: {
        AND: [
          projectsVisibleTo(caller),
          { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        ],
      },
      select: { id: true, code: true, name: true },
    });
    const me = members.find((m) => m.id === caller.membershipId);
    return {
      meetings: meetings.map((m) => ({
        id: m.id,
        title: m.title,
        meetingDate: toIsoDate(m.meetingDate),
      })),
      actions: meetings.flatMap((m) =>
        m.actions.map((a) => ({ meetingId: m.id, title: a.title })),
      ),
      meetingActionCounts: new Map(
        meetings.map((m) => [m.id, m.actions.length]),
      ),
      projects,
      people,
      uploader: { id: caller.membershipId, name: me?.user.name ?? 'you' },
    };
  }
}
