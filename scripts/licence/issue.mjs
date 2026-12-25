// Issues a SIMS licence file (ADR-068).
//
//   npm run licence:issue -- --licensee "Acme Holdings Ltd" --users 50 --companies 3 --expires 2027-12-31
//   npm run licence:issue -- --licensee "My Office" --users unlimited --companies unlimited --no-end --complimentary
//
// Options
//   --licensee <name>      who it is for (required)
//   --users <n|unlimited>  people with access across the install (required)
//   --companies <n|unlimited>  companies on the install (default 1)
//   --expires <YYYY-MM-DD> last day it is valid, or --no-end for a licence that never ends
//   --complimentary        given free (shown as such in Administration)
//   --key <file>           the signing key (default ~/.sims/licence-signing-key.pem)
//   --out <file>           where to write it (default ~/.sims/licences/<licensee>.sims-licence)
//
// Send the customer the file. In SIMS, a system administrator installs it in
// Administration → Licence, or the server reads it from SIMS_LICENCE_FILE.
import { createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  codec,
  DEFAULT_KEY_FILE,
  fail,
  insideRepo,
  registeredKeyIds,
} from "./common.mjs";

const { values } = parseArgs({
  options: {
    licensee: { type: "string" },
    users: { type: "string" },
    companies: { type: "string", default: "1" },
    expires: { type: "string" },
    "no-end": { type: "boolean", default: false },
    complimentary: { type: "boolean", default: false },
    key: { type: "string" },
    out: { type: "string" },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  const self = readFileSync(new URL(import.meta.url), "utf8");
  console.log(self.split("\nimport ")[0].replace(/^\/\/ ?/gm, ""));
  process.exit(0);
}

const limit = (value, name) => {
  if (value === undefined) fail(`Give --${name} (a number, or unlimited).`);
  if (value === "unlimited") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1)
    fail(`--${name} must be a whole number of 1 or more, or unlimited.`);
  return n;
};

if (!values.licensee?.trim()) fail('Give --licensee "<who it is for>".');
const maxUsers = limit(values.users, "users");
const maxOrganisations = limit(values.companies, "companies");
if (values["no-end"] === Boolean(values.expires)) {
  fail("Give either --expires YYYY-MM-DD or --no-end.");
}

const keyFile = values.key
  ? resolve(process.env.INIT_CWD ?? process.cwd(), values.key)
  : DEFAULT_KEY_FILE;
if (!existsSync(keyFile))
  fail(`No signing key at ${keyFile}. Make one first: npm run licence:keygen`);
const privateKey = createPrivateKey(readFileSync(keyFile, "utf8"));
const publicKey = createPublicKey(privateKey);
const keyId = codec.keyIdFor(publicKey);

const today = new Date().toISOString().slice(0, 10);
const terms = {
  format: 1,
  id: `SIMS-${today.slice(0, 4)}-${randomBytes(4).toString("hex").toUpperCase()}`,
  keyId,
  licensee: values.licensee.trim(),
  kind: values.complimentary ? "COMPLIMENTARY" : "PAID",
  maxUsers,
  maxOrganisations,
  issuedOn: today,
  expiresOn: values["no-end"] ? null : values.expires,
};
if (!codec.checkTerms(terms)) {
  fail(
    "Those terms are not valid: check the end date (YYYY-MM-DD, today or later).",
  );
}

const text = codec.encodeLicence(terms, privateKey);
const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
if (!codec.decodeLicence(text, { [keyId]: pem }).ok)
  fail("The licence did not check out.");

const slug =
  terms.licensee.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
  "licence";
const outFile = values.out
  ? resolve(process.env.INIT_CWD ?? process.cwd(), values.out)
  : join(dirname(DEFAULT_KEY_FILE), "licences", `${slug}.sims-licence`);
if (insideRepo(outFile))
  fail(
    "Keep licence files outside the repository, so they are never committed.",
  );
mkdirSync(dirname(outFile), { recursive: true });
if (existsSync(outFile))
  fail(`${outFile} already exists: choose another --out.`);
writeFileSync(outFile, text, { flag: "wx" });

const show = (n) => (n === null ? "unlimited" : String(n));
console.log(`
  Licence ${terms.id} for ${terms.licensee}
    Kind:       ${terms.kind === "COMPLIMENTARY" ? "complimentary (free)" : "paid"}
    Users:      ${show(maxUsers)}
    Companies:  ${show(maxOrganisations)}
    Valid to:   ${terms.expiresOn ?? "no end date"}
  Written to ${outFile}
`);
if (!registeredKeyIds().includes(keyId)) {
  console.warn(
    `  Note: key ${keyId} is not listed in public-keys.ts, so SIMS builds will not accept\n` +
      "  this licence yet. Run: npm run licence:keygen -- --register, then commit and redeploy.\n",
  );
}
