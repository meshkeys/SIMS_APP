-- Market indicators fetched from official feeds (slice 51d, ADR-059).

-- AlterTable
ALTER TABLE "Indicator" ADD COLUMN     "feed" TEXT,
ADD COLUMN     "feedCheckedAt" TIMESTAMP(3),
ADD COLUMN     "feedProblem" TEXT;

ALTER TABLE "Indicator" ADD CONSTRAINT "Indicator_feed_check" CHECK (
  "feed" IS NULL OR "feed" IN (
    'CBN_USD_OFFICIAL',
    'CBN_HEADLINE_INFLATION',
    'CBN_FOOD_INFLATION',
    'CBN_POLICY_RATE',
    'WORLD_BANK_NGA_GDP_GROWTH',
    'FRED_BRENT',
    'FRED_FED_FUNDS_UPPER'
  )
);

-- The usual indicators already added get their feed and the exact page of
-- their figures, where the unit and the address are still the starter's.
UPDATE "Indicator" AS i
SET "feed" = s.feed,
    "source" = s.source,
    "sourceUrl" = s.url
FROM (VALUES
  ('Exchange rate, naira per US dollar (official market)', '₦ per $', 'https://www.cbn.gov.ng', 'CBN_USD_OFFICIAL', 'Central Bank of Nigeria', 'https://www.cbn.gov.ng/rates/ExchRateByCurrency.html'),
  ('Headline inflation (year on year)', '%', 'https://nigerianstat.gov.ng', 'CBN_HEADLINE_INFLATION', 'National Bureau of Statistics, as published by the Central Bank of Nigeria', 'https://www.cbn.gov.ng/rates/inflrates.html'),
  ('Food inflation (year on year)', '%', 'https://nigerianstat.gov.ng', 'CBN_FOOD_INFLATION', 'National Bureau of Statistics, as published by the Central Bank of Nigeria', 'https://www.cbn.gov.ng/rates/inflrates.html'),
  ('Monetary Policy Rate', '%', 'https://www.cbn.gov.ng', 'CBN_POLICY_RATE', 'Central Bank of Nigeria', 'https://www.cbn.gov.ng/rates/mnymktind.html'),
  ('Brent crude oil price', '$ per barrel', 'https://www.eia.gov', 'FRED_BRENT', 'U.S. Energy Information Administration, via FRED', 'https://fred.stlouisfed.org/series/DCOILBRENTEU'),
  ('US federal funds rate (upper bound)', '%', 'https://www.federalreserve.gov', 'FRED_FED_FUNDS_UPPER', 'US Federal Reserve, via FRED', 'https://fred.stlouisfed.org/series/DFEDTARU')
) AS s(name, unit, old_url, feed, source, url)
WHERE i."name" = s.name
  AND trim(i."unit") = s.unit
  AND i."sourceUrl" = s.old_url
  AND i."feed" IS NULL;

-- Quarterly GDP has no readable feed: point it at the reports.
UPDATE "Indicator"
SET "sourceUrl" = 'https://nigerianstat.gov.ng/elibrary'
WHERE "name" = 'Real GDP growth (year on year)'
  AND "sourceUrl" = 'https://nigerianstat.gov.ng';

-- Organisations with the usual set also get annual GDP growth, which has one.
INSERT INTO "Indicator" (
  "id", "organisationId", "name", "category", "unit", "frequency",
  "source", "sourceUrl", "description", "feed", "updatedAt"
)
SELECT
  gen_random_uuid(), q."organisationId", 'Real GDP growth (annual)', 'ECONOMY', '%', 'YEARLY',
  'World Bank',
  'https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG?locations=NG',
  'Growth of the economy after inflation over each calendar year, recorded against 31 December.',
  'WORLD_BANK_NGA_GDP_GROWTH', CURRENT_TIMESTAMP
FROM "Indicator" AS q
WHERE q."name" = 'Real GDP growth (year on year)'
  AND NOT EXISTS (
    SELECT 1 FROM "Indicator" AS a
    WHERE a."organisationId" = q."organisationId"
      AND lower(a."name") = lower('Real GDP growth (annual)')
  );
