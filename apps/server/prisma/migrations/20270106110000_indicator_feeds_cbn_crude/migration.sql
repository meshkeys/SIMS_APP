-- Market indicator feeds kept to sources that answer (slice 51d, ADR-059):
-- crude oil from the Central Bank of Nigeria instead of Brent from FRED; the
-- US federal funds rate and quarterly GDP growth leave the usual set.

ALTER TABLE "Indicator" DROP CONSTRAINT "Indicator_feed_check";

-- Brent from FRED becomes the Central Bank's crude price, while it has no
-- values and the new name is free; with values it is kept, typed in.
UPDATE "Indicator" AS i
SET "name" = 'Crude oil price (Bonny Light)',
    "source" = 'Central Bank of Nigeria',
    "sourceUrl" = 'https://www.cbn.gov.ng/rates/DailyCrude.html',
    "description" = 'Nigeria’s benchmark crude. Oil earnings drive the foreign reserves, and so the naira and government spending.',
    "feed" = 'CBN_CRUDE_OIL',
    "feedCheckedAt" = NULL,
    "feedProblem" = NULL
WHERE i."feed" = 'FRED_BRENT'
  AND NOT EXISTS (SELECT 1 FROM "IndicatorValue" v WHERE v."indicatorId" = i.id)
  AND NOT EXISTS (
    SELECT 1 FROM "Indicator" o
    WHERE o."organisationId" = i."organisationId"
      AND lower(o."name") = lower('Crude oil price (Bonny Light)')
  );

-- The US federal funds rate and quarterly GDP growth from the usual set:
-- deleted while nothing is recorded or rests on them, archived otherwise.
DELETE FROM "Indicator" AS i
WHERE i."name" IN ('US federal funds rate (upper bound)', 'Real GDP growth (year on year)')
  AND NOT EXISTS (SELECT 1 FROM "IndicatorValue" v WHERE v."indicatorId" = i.id)
  AND NOT EXISTS (SELECT 1 FROM "InitiativeAssumption" a WHERE a."indicatorId" = i.id);

UPDATE "Indicator"
SET "archivedAt" = COALESCE("archivedAt", CURRENT_TIMESTAMP),
    "usedForInflation" = false
WHERE "name" IN ('US federal funds rate (upper bound)', 'Real GDP growth (year on year)');

-- No feed is read from FRED any more.
UPDATE "Indicator"
SET "feed" = NULL, "feedCheckedAt" = NULL, "feedProblem" = NULL
WHERE "feed" IN ('FRED_BRENT', 'FRED_FED_FUNDS_UPPER');

ALTER TABLE "Indicator" ADD CONSTRAINT "Indicator_feed_check" CHECK (
  "feed" IS NULL OR "feed" IN (
    'CBN_USD_OFFICIAL',
    'CBN_HEADLINE_INFLATION',
    'CBN_FOOD_INFLATION',
    'CBN_POLICY_RATE',
    'CBN_CRUDE_OIL',
    'WORLD_BANK_NGA_GDP_GROWTH'
  )
);
