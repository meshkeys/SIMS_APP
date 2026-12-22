-- AlterTable
ALTER TABLE "Indicator" ADD COLUMN     "usedForInflation" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Kpi" ADD COLUMN     "benchmarkIndicatorId" UUID;

-- AddForeignKey
ALTER TABLE "Kpi" ADD CONSTRAINT "Kpi_benchmarkIndicatorId_fkey" FOREIGN KEY ("benchmarkIndicatorId") REFERENCES "Indicator"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One inflation measure per organisation.
CREATE UNIQUE INDEX "Indicator_one_inflation_measure"
  ON "Indicator" ("organisationId") WHERE "usedForInflation";

CREATE INDEX "Kpi_benchmarkIndicatorId_idx" ON "Kpi" ("benchmarkIndicatorId");
