-- CreateTable
CREATE TABLE "Indicator" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "source" TEXT,
    "sourceUrl" TEXT,
    "description" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Indicator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndicatorValue" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "value" DECIMAL(20,6) NOT NULL,
    "note" TEXT,
    "recordedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndicatorValue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Indicator_organisationId_name_key" ON "Indicator"("organisationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Indicator_id_organisationId_key" ON "Indicator"("id", "organisationId");

-- CreateIndex
CREATE INDEX "IndicatorValue_organisationId_indicatorId_date_idx" ON "IndicatorValue"("organisationId", "indicatorId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "IndicatorValue_indicatorId_date_key" ON "IndicatorValue"("indicatorId", "date");

-- AddForeignKey
ALTER TABLE "Indicator" ADD CONSTRAINT "Indicator_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Indicator" ADD CONSTRAINT "Indicator_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IndicatorValue" ADD CONSTRAINT "IndicatorValue_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IndicatorValue" ADD CONSTRAINT "IndicatorValue_indicatorId_organisationId_fkey" FOREIGN KEY ("indicatorId", "organisationId") REFERENCES "Indicator"("id", "organisationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IndicatorValue" ADD CONSTRAINT "IndicatorValue_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row-level security: each organisation sees only its own rows.
SELECT sims_enable_tenant_rls('"Indicator"');
SELECT sims_enable_tenant_rls('"IndicatorValue"');

ALTER TABLE "Indicator"
  ADD CONSTRAINT "Indicator_category_check"
  CHECK ("category" IN ('ECONOMY', 'SECTOR', 'PEER', 'OTHER'));
ALTER TABLE "Indicator"
  ADD CONSTRAINT "Indicator_frequency_check"
  CHECK ("frequency" IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'WHEN_CHANGED'));
