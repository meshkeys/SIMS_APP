// Makes the vendor's licence signing key, once (ADR-068).
//
//   npm run licence:keygen                  new key in ~/.sims/licence-signing-key.pem
//   npm run licence:keygen -- --key <file>  somewhere else (never inside the repository)
//   npm run licence:keygen -- --register    list an existing key's public half again
//
// The private key stays in that file: it is never printed and must never be
// committed. Its public half is written into
// apps/server/src/domain/licensing/public-keys.ts, which is committed, so
// every build from then on accepts licences signed with it.
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
} from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  codec,
  DEFAULT_KEY_FILE,
  fail,
  insideRepo,
  PUBLIC_KEYS_FILE,
  registeredKeyIds,
} from "./common.mjs";

const { values } = parseArgs({
  options: {
    key: { type: "string" },
    register: { type: "boolean", default: false },
  },
});
const keyFile = values.key
  ? resolve(process.env.INIT_CWD ?? process.cwd(), values.key)
  : DEFAULT_KEY_FILE;
if (insideRepo(keyFile)) {
  fail(
    "The signing key must live outside the repository, so it is never committed.",
  );
}

let publicKey;
if (values.register) {
  if (!existsSync(keyFile)) fail(`No signing key at ${keyFile}.`);
  publicKey = createPublicKey(createPrivateKey(readFileSync(keyFile, "utf8")));
} else {
  if (existsSync(keyFile)) {
    fail(
      `A signing key already exists at ${keyFile}. Keep using it (add --register if this ` +
        "build does not list it yet), or choose another file with --key.",
    );
  }
  const pair = generateKeyPairSync("ed25519");
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(
    keyFile,
    pair.privateKey.export({ type: "pkcs8", format: "pem" }),
    {
      mode: 0o600,
      flag: "wx",
    },
  );
  try {
    chmodSync(keyFile, 0o600);
  } catch {
    // Windows keeps its own permissions; the file is in the user's profile.
  }
  publicKey = pair.publicKey;
}

const keyId = codec.keyIdFor(publicKey);
if (registeredKeyIds().includes(keyId)) {
  console.log(`\n  Key ${keyId} is already listed in public-keys.ts.\n`);
} else {
  const pem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString()
    .trim();
  const source = readFileSync(PUBLIC_KEYS_FILE, "utf8");
  const marker = "  // licence-keys:end";
  if (!source.includes(marker))
    fail("public-keys.ts has lost its licence-keys:end marker.");
  const entry = `  '${keyId}': ${JSON.stringify(`${pem}\n`)},\n`;
  writeFileSync(PUBLIC_KEYS_FILE, source.replace(marker, `${entry}${marker}`));
  console.log(
    `\n  Listed key ${keyId} in apps/server/src/domain/licensing/public-keys.ts.`,
  );
}

console.log(`
  Signing key: ${keyFile}

  - Back this file up somewhere safe and private (a password manager or an
    encrypted drive). Anyone holding it can make SIMS licences; if it is lost,
    you can make a new one, but licences signed with the old key need the old
    key's public half to stay listed.
  - Commit public-keys.ts (it holds only the public half) and redeploy, so
    builds accept licences signed with this key.
  - Then issue licences with: npm run licence:issue -- --help
`);
