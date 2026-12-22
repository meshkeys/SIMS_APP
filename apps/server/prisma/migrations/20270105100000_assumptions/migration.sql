-- AlterEnum
ALTER TYPE "EscalationSource" ADD VALUE 'BROKEN_ASSUMPTION';

-- CreateTable
CREATE TABLE "InitiativeAssumption" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "initiativeId" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "direction" TEXT NOT NULL,
    "threshold" DECIMAL(20,6) NOT NULL,
    "severity" "Severity" NOT NULL DEFAULT 'HIGH',
    "benefitAtRisk" DECIMAL(18,2),
    "impact" TEXT,
    "state" TEXT NOT NULL DEFAULT 'NO_DATA',
    "stateSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "brokenValue" DECIMAL(20,6),
    "brokenOn" DATE,
    "escalationId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InitiativeAssumption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InitiativeAssumption_organisationId_indicatorId_idx" ON "InitiativeAssumption"("organisationId", "indicatorId");

-- CreateIndex
CREATE INDEX "InitiativeAssumption_initiativeId_idx" ON "InitiativeAssumption"("initiativeId");

-- AddForeignKey
ALTER TABLE "InitiativeAssumption" ADD CONSTRAINT "InitiativeAssumption_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InitiativeAssumption" ADD CONSTRAINT "InitiativeAssumption_initiativeId_fkey" FOREIGN KEY ("initiativeId") REFERENCES "Initiative"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InitiativeAssumption" ADD CONSTRAINT "InitiativeAssumption_indicatorId_organisationId_fkey" FOREIGN KEY ("indicatorId", "organisationId") REFERENCES "Indicator"("id", "organisationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InitiativeAssumption" ADD CONSTRAINT "InitiativeAssumption_escalationId_fkey" FOREIGN KEY ("escalationId") REFERENCES "Escalation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InitiativeAssumption" ADD CONSTRAINT "InitiativeAssumption_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row-level security: each organisation sees only its own rows.
SELECT sims_enable_tenant_rls('"InitiativeAssumption"');

ALTER TABLE "InitiativeAssumption"
  ADD CONSTRAINT "InitiativeAssumption_direction_check"
  CHECK ("direction" IN ('AT_MOST', 'AT_LEAST'));
ALTER TABLE "InitiativeAssumption"
  ADD CONSTRAINT "InitiativeAssumption_state_check"
  CHECK ("state" IN ('HOLDS', 'BROKEN', 'NO_DATA'));
ALTER TABLE "InitiativeAssumption"
  ADD CONSTRAINT "InitiativeAssumption_benefitAtRisk_check"
  CHECK ("benefitAtRisk" IS NULL OR "benefitAtRisk" >= 0);
