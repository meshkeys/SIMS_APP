-- Project budget lines and resource requests (ADR-048). Tenant tables:
-- row-level security like every other one.

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('PEOPLE', 'EQUIPMENT', 'SOFTWARE', 'FUNDING', 'SPACE', 'SERVICES', 'OTHER');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('REQUESTED', 'APPROVED', 'DECLINED', 'SECURED');

-- CreateTable
CREATE TABLE "ProjectBudgetLine" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "budgeted" DECIMAL(18,2) NOT NULL,
    "spent" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectBudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectResource" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "workstreamId" UUID,
    "budgetLineId" UUID,
    "name" TEXT NOT NULL,
    "type" "ResourceType" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "estimatedCost" DECIMAL(18,2),
    "neededBy" DATE,
    "justification" TEXT,
    "status" "ResourceStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "securedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectResource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectBudgetLine_organisationId_idx" ON "ProjectBudgetLine"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBudgetLine_projectId_category_key" ON "ProjectBudgetLine"("projectId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBudgetLine_id_organisationId_key" ON "ProjectBudgetLine"("id", "organisationId");

-- CreateIndex
CREATE INDEX "ProjectResource_projectId_idx" ON "ProjectResource"("projectId");

-- CreateIndex
CREATE INDEX "ProjectResource_organisationId_status_idx" ON "ProjectResource"("organisationId", "status");

-- CreateIndex
CREATE INDEX "ProjectResource_workstreamId_idx" ON "ProjectResource"("workstreamId");

-- CreateIndex
CREATE INDEX "ProjectResource_budgetLineId_idx" ON "ProjectResource"("budgetLineId");

-- AddForeignKey
ALTER TABLE "ProjectBudgetLine" ADD CONSTRAINT "ProjectBudgetLine_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectBudgetLine" ADD CONSTRAINT "ProjectBudgetLine_projectId_organisationId_fkey" FOREIGN KEY ("projectId", "organisationId") REFERENCES "Project"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_projectId_organisationId_fkey" FOREIGN KEY ("projectId", "organisationId") REFERENCES "Project"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_workstreamId_fkey" FOREIGN KEY ("workstreamId") REFERENCES "ProjectWorkstream"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_budgetLineId_fkey" FOREIGN KEY ("budgetLineId") REFERENCES "ProjectBudgetLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "Membership"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectResource" ADD CONSTRAINT "ProjectResource_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant isolation.
SELECT sims_enable_tenant_rls('"ProjectBudgetLine"');
SELECT sims_enable_tenant_rls('"ProjectResource"');

-- Integrity the API must never break.
ALTER TABLE "ProjectBudgetLine"
  ADD CONSTRAINT "ProjectBudgetLine_amounts_check" CHECK ("budgeted" >= 0 AND "spent" >= 0);
ALTER TABLE "ProjectResource"
  ADD CONSTRAINT "ProjectResource_quantity_check" CHECK ("quantity" >= 1),
  ADD CONSTRAINT "ProjectResource_cost_check" CHECK ("estimatedCost" IS NULL OR "estimatedCost" >= 0),
  ADD CONSTRAINT "ProjectResource_decided_check" CHECK (("status" = 'REQUESTED') = ("decidedAt" IS NULL));

