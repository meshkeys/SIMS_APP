-- Projects (ADR-046): work delivered outside the strategic plan, with a
-- part per department (workstream) and tasks. Tenant tables: row-level
-- security like every other one.

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" UUID,
    "ownerInvitationId" UUID,
    "sponsorId" UUID,
    "startDate" DATE,
    "endDate" DATE,
    "status" "ProjectStatus" NOT NULL DEFAULT 'PLANNING',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectWorkstream" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "departmentId" UUID,
    "leadId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectWorkstream_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTask" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "workstreamId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "assigneeId" UUID,
    "assigneeInvitationId" UUID,
    "startDate" DATE,
    "dueDate" DATE,
    "isMilestone" BOOLEAN NOT NULL DEFAULT false,
    "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
    "completedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Project_organisationId_status_idx" ON "Project"("organisationId", "status");

-- CreateIndex
CREATE INDEX "Project_ownerId_idx" ON "Project"("ownerId");

-- CreateIndex
CREATE INDEX "Project_ownerInvitationId_idx" ON "Project"("ownerInvitationId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_organisationId_code_key" ON "Project"("organisationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Project_id_organisationId_key" ON "Project"("id", "organisationId");

-- CreateIndex
CREATE INDEX "ProjectWorkstream_organisationId_idx" ON "ProjectWorkstream"("organisationId");

-- CreateIndex
CREATE INDEX "ProjectWorkstream_leadId_idx" ON "ProjectWorkstream"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectWorkstream_projectId_name_key" ON "ProjectWorkstream"("projectId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectWorkstream_id_organisationId_key" ON "ProjectWorkstream"("id", "organisationId");

-- CreateIndex
CREATE INDEX "ProjectTask_projectId_idx" ON "ProjectTask"("projectId");

-- CreateIndex
CREATE INDEX "ProjectTask_workstreamId_idx" ON "ProjectTask"("workstreamId");

-- CreateIndex
CREATE INDEX "ProjectTask_assigneeInvitationId_idx" ON "ProjectTask"("assigneeInvitationId");

-- CreateIndex
CREATE INDEX "ProjectTask_organisationId_assigneeId_status_idx" ON "ProjectTask"("organisationId", "assigneeId", "status");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_ownerInvitationId_fkey" FOREIGN KEY ("ownerInvitationId") REFERENCES "Invitation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectWorkstream" ADD CONSTRAINT "ProjectWorkstream_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectWorkstream" ADD CONSTRAINT "ProjectWorkstream_projectId_organisationId_fkey" FOREIGN KEY ("projectId", "organisationId") REFERENCES "Project"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectWorkstream" ADD CONSTRAINT "ProjectWorkstream_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectWorkstream" ADD CONSTRAINT "ProjectWorkstream_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_projectId_organisationId_fkey" FOREIGN KEY ("projectId", "organisationId") REFERENCES "Project"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_workstreamId_organisationId_fkey" FOREIGN KEY ("workstreamId", "organisationId") REFERENCES "ProjectWorkstream"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_assigneeInvitationId_fkey" FOREIGN KEY ("assigneeInvitationId") REFERENCES "Invitation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant isolation.
SELECT sims_enable_tenant_rls('"Project"');
SELECT sims_enable_tenant_rls('"ProjectWorkstream"');
SELECT sims_enable_tenant_rls('"ProjectTask"');

-- Integrity the API must never break.
ALTER TABLE "Project"
  ADD CONSTRAINT "Project_dates_check" CHECK ("startDate" IS NULL OR "endDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "Project_one_owner_check" CHECK ("ownerId" IS NULL OR "ownerInvitationId" IS NULL);
ALTER TABLE "ProjectTask"
  ADD CONSTRAINT "ProjectTask_dates_check" CHECK ("startDate" IS NULL OR "dueDate" IS NULL OR "dueDate" >= "startDate"),
  ADD CONSTRAINT "ProjectTask_one_assignee_check" CHECK ("assigneeId" IS NULL OR "assigneeInvitationId" IS NULL);
