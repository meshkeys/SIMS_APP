-- Benefits entry (slice 9b): how a benefit is measured, and who recorded
-- each realised figure.
ALTER TABLE "Benefit" ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE "BenefitActual" ADD COLUMN IF NOT EXISTS "recordedById" UUID;
ALTER TABLE "BenefitActual" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
