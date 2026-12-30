#!/usr/bin/env node
/**
 * Fails when a production dependency has a high or critical advisory that is
 * not accepted in accepted-advisories.json (ADR-083). Run in CI after
 * `npm ci`; locally: `npm run audit:gate`.
 *
 * Warns, without failing, when an accepted advisory is past its review date
 * or no longer reported (so its entry can be removed).
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const accepted = JSON.parse(
  readFileSync(new URL("./accepted-advisories.json", import.meta.url), "utf8"),
).advisories;
const BLOCKING = new Set(["high", "critical"]);

let raw;
try {
  raw = execSync("npm audit --omit=dev --json", {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (error) {
  // npm audit exits non-zero when it finds anything; its JSON is still on stdout.
  raw = error.stdout;
  if (!raw) throw error;
}
const report = JSON.parse(raw);
if (report.error) {
  console.error(
    `npm audit failed: ${report.error.summary ?? report.error.code}`,
  );
  process.exit(2);
}

/** Every advisory reported, by id (GHSA-…), with its package and severity. */
const found = new Map();
for (const [name, vuln] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of vuln.via) {
    if (typeof via !== "object") continue;
    const id =
      String(via.url ?? "")
        .split("/")
        .pop() || String(via.source);
    found.set(id, {
      id,
      name,
      severity: via.severity,
      title: via.title,
      url: via.url,
    });
  }
}

const acceptedIds = new Set(accepted.map((a) => a.id));
const blocking = [...found.values()].filter(
  (a) => BLOCKING.has(a.severity) && !acceptedIds.has(a.id),
);

const today = new Date().toISOString().slice(0, 10);
for (const a of accepted) {
  if (!found.has(a.id))
    console.warn(
      `note: ${a.id} (${a.package}) is no longer reported; remove it from accepted-advisories.json`,
    );
  else if (a.reviewBy < today)
    console.warn(
      `note: ${a.id} (${a.package}) was due for review on ${a.reviewBy}`,
    );
}

const others = [...found.values()].filter((a) => !blocking.includes(a));
if (others.length)
  console.log(
    `Known or lower-severity advisories in production dependencies: ${others
      .map(
        (a) =>
          `${a.name} ${a.id} (${a.severity}${acceptedIds.has(a.id) ? ", accepted" : ""})`,
      )
      .join("; ")}`,
  );

if (blocking.length) {
  console.error("High or critical advisories in production dependencies:");
  for (const a of blocking)
    console.error(`  ${a.severity.padEnd(8)} ${a.title} (${a.name}) ${a.url}`);
  console.error(
    "Update the dependency, or, if it cannot reach SIMS, accept it in scripts/security/accepted-advisories.json with the reason and a review date.",
  );
  process.exit(1);
}
console.log(
  "No unaccepted high or critical advisories in production dependencies.",
);
