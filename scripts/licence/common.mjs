// Shared by the licence tools (ADR-068). These run only on the vendor's
// machine: the Docker image leaves out the scripts folder.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const PUBLIC_KEYS_FILE = join(
  ROOT,
  "apps/server/src/domain/licensing/public-keys.ts",
);
export const DEFAULT_KEY_FILE = join(
  homedir(),
  ".sims",
  "licence-signing-key.pem",
);

/** The licence format itself, the same file the server checks with. */
export const codec = await import(
  new URL(
    "../../apps/server/src/domain/licensing/licence-codec.ts",
    import.meta.url,
  )
);

export function insideRepo(path) {
  const rel = relative(ROOT, resolve(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Key ids already listed in public-keys.ts. */
export function registeredKeyIds() {
  if (!existsSync(PUBLIC_KEYS_FILE)) return [];
  const text = readFileSync(PUBLIC_KEYS_FILE, "utf8");
  return [...text.matchAll(/^\s*'([0-9a-f]{12})':/gm)].map((m) => m[1]);
}

export function fail(message) {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}
