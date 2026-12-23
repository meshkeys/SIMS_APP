-- Quarterly realignment review (slice 51f, ADR-061): reviews and the
-- priority and decision each initiative in delivery gets in them.

-- CreateTable
CREATE TABLE "RealignmentReview" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "openedById" UUID,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RealignmentReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RealignmentDecision" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "initiativeId" UUID NOT NULL,
    "priority" INTEGER NOT NULL,
    "decision" TEXT NOT NULL,
    "reason" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "priorityBefore" INTEGER,
    "statusBefore" "InitiativeStatus",
    "statusAfter" "InitiativeStatus",
    "signals" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RealignmentDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RealignmentReview_organisationId_openedAt_idx" ON "RealignmentReview"("organisationId", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RealignmentReview_id_organisationId_key" ON "RealignmentReview"("id", "organisationId");

-- CreateIndex
CREATE INDEX "RealignmentDecision_organisationId_initiativeId_idx" ON "RealignmentDecision"("organisationId", "initiativeId");

-- CreateIndex
CREATE UNIQUE INDEX "RealignmentDecision_reviewId_initiativeId_key" ON "RealignmentDecision"("reviewId", "initiativeId");

-- AddForeignKey
ALTER TABLE "RealignmentReview" ADD CONSTRAINT "RealignmentReview_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentReview" ADD CONSTRAINT "RealignmentReview_planId_organisationId_fkey" FOREIGN KEY ("planId", "organisationId") REFERENCES "StrategicPlan"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentReview" ADD CONSTRAINT "RealignmentReview_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentReview" ADD CONSTRAINT "RealignmentReview_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentDecision" ADD CONSTRAINT "RealignmentDecision_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentDecision" ADD CONSTRAINT "RealignmentDecision_reviewId_organisationId_fkey" FOREIGN KEY ("reviewId", "organisationId") REFERENCES "RealignmentReview"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentDecision" ADD CONSTRAINT "RealignmentDecision_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RealignmentDecision" ADD CONSTRAINT "RealignmentDecision_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row-level security: each organisation sees only its own rows.
SELECT sims_enable_tenant_rls('"RealignmentReview"');
SELECT sims_enable_tenant_rls('"RealignmentDecision"');

ALTER TABLE "RealignmentReview"
  ADD CONSTRAINT "RealignmentReview_status_check"
  CHECK ("status" IN ('OPEN', 'CLOSED'));
ALTER TABLE "RealignmentReview"
  ADD CONSTRAINT "RealignmentReview_closed_check"
  CHECK (("status" = 'CLOSED') = ("closedAt" IS NOT NULL));
-- One open review at a time per organisation.
CREATE UNIQUE INDEX "RealignmentReview_one_open"
  ON "RealignmentReview"("organisationId") WHERE "status" = 'OPEN';

ALTER TABLE "RealignmentDecision"
  ADD CONSTRAINT "RealignmentDecision_decision_check"
  CHECK ("decision" IN ('CONTINUE', 'SPEED_UP', 'PAUSE', 'STOP'));
ALTER TABLE "RealignmentDecision"
  ADD CONSTRAINT "RealignmentDecision_priority_check"
  CHECK ("priority" BETWEEN 1 AND 5);
