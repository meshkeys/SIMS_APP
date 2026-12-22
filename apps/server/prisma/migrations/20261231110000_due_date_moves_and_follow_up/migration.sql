-- AlterTable
ALTER TABLE "MeetingAction" ADD COLUMN     "dueDateMoves" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalationLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstDueDate" DATE;

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "overdueLeadDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "overdueOfficeDays" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "ProjectTask" ADD COLUMN     "dueDateMoves" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalationLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstDueDate" DATE;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "dueDateMoves" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstDueDate" DATE;


-- Follow-up windows: 0 is off; the Strategy Office step comes after the lead step.
ALTER TABLE "Organisation" ADD CONSTRAINT "Organisation_overdue_days_check"
  CHECK ("overdueLeadDays" BETWEEN 0 AND 60 AND "overdueOfficeDays" BETWEEN 0 AND 120);
