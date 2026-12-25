/**
 * The licence file (slice 55, ADR-068).
 *
 *   -----BEGIN SIMS LICENCE-----
 *   <terms as base64url JSON>.<Ed25519 signature as base64url>
 *   -----END SIMS LICENCE-----
 *
 * The vendor signs the terms with a private key that never leaves their
 * machine; every SIMS build carries the matching public keys and checks the
 * signature offline, so an install needs no internet to be licensed and a
 * changed word in the terms breaks the signature.
 *
 * Kept free of relative imports and of TypeScript-only syntax so the
 * vendor's scripts (scripts/licence/*.mjs) can load this very file with
 * Node's type stripping: one implementation signs and checks.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign,
  verify,
} from 'node:crypto';

export const LICENCE_BEGIN = '-----BEGIN SIMS LICENCE-----';
export const LICENCE_END = '-----END SIMS LICENCE-----';

export type LicenceKind = 'PAID' | 'COMPLIMENTARY';

/** What a licence grants. Dates are calendar days (YYYY-MM-DD). */
export interface LicenceTerms {
  format: 1;
  /** Unique per licence issued, quoted on renewals and support. */
  id: string;
  /** Which signing key made it (lets the vendor replace a key later). */
  keyId: string;
  /** Who it is for, e.g. "Acme Holdings Ltd". */
  licensee: string;
  /** COMPLIMENTARY: given free, e.g. the vendor's own employer. */
  kind: LicenceKind;
  /** People with access across the whole install; null = unlimited. */
  maxUsers: number | null;
  /** Companies (organisations) on the install; null = unlimited. */
  maxOrganisations: number | null;
  issuedOn: string;
  /** Last day it is valid; null = never ends. */
  expiresOn: string | null;
}

export type LicenceProblem = 'MALFORMED' | 'UNKNOWN_KEY' | 'BAD_SIGNATURE';

export type DecodedLicence =
  { ok: true; terms: LicenceTerms } | { ok: false; problem: LicenceProblem };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

function isLimit(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && Number.isInteger(value) && value >= 1)
  );
}

function isText(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= max
  );
}

/** The terms if `value` is a well-formed set of them, otherwise null. */
export function checkTerms(value: unknown): LicenceTerms | null {
  if (typeof value !== 'object' || value === null) return null;
  const t = value as Record<string, unknown>;
  const valid =
    t.format === 1 &&
    isText(t.id, 64) &&
    isText(t.keyId, 64) &&
    isText(t.licensee, 200) &&
    (t.kind === 'PAID' || t.kind === 'COMPLIMENTARY') &&
    isLimit(t.maxUsers) &&
    isLimit(t.maxOrganisations) &&
    isCalendarDay(t.issuedOn) &&
    (t.expiresOn === null || isCalendarDay(t.expiresOn)) &&
    (t.expiresOn === null || (t.expiresOn as string) >= (t.issuedOn as string));
  if (!valid) return null;
  return {
    format: 1,
    id: t.id as string,
    keyId: t.keyId as string,
    licensee: (t.licensee as string).trim(),
    kind: t.kind as LicenceKind,
    maxUsers: t.maxUsers as number | null,
    maxOrganisations: t.maxOrganisations as number | null,
    issuedOn: t.issuedOn as string,
    expiresOn: t.expiresOn as string | null,
  };
}

/** A short, stable id for a public key: the start of its SHA-256. */
export function keyIdFor(publicKey: KeyObject | string): string {
  const key =
    typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
  const der = key.export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(der).digest('hex').slice(0, 12);
}

/** Signs the terms and wraps them as a licence file's text. */
export function encodeLicence(
  terms: LicenceTerms,
  privateKey: KeyObject | string,
): string {
  if (!checkTerms(terms)) throw new Error('These licence terms are not valid.');
  const key =
    typeof privateKey === 'string' ? createPrivateKey(privateKey) : privateKey;
  const body = Buffer.from(JSON.stringify(terms), 'utf8').toString('base64url');
  const signature = sign(null, Buffer.from(body, 'ascii'), key).toString(
    'base64url',
  );
  const token = `${body}.${signature}`;
  const lines = token.match(/.{1,64}/g) ?? [token];
  return [LICENCE_BEGIN, ...lines, LICENCE_END, ''].join('\n');
}

/**
 * Reads a licence file's text and checks its signature against the public
 * keys this build trusts (keyId → PEM). Extra text around the markers, line
 * breaks and spaces (from email or copy and paste) are ignored.
 */
export function decodeLicence(
  text: string,
  publicKeys: Readonly<Record<string, string>>,
): DecodedLicence {
  const start = text.indexOf(LICENCE_BEGIN);
  const end = text.indexOf(LICENCE_END);
  if (start < 0 || end < start) return { ok: false, problem: 'MALFORMED' };
  const token = text
    .slice(start + LICENCE_BEGIN.length, end)
    .replace(/\s+/g, '');
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, problem: 'MALFORMED' };
  }
  const [body, signature] = parts as [string, string];

  let terms: LicenceTerms | null;
  try {
    terms = checkTerms(
      JSON.parse(Buffer.from(body, 'base64url').toString('utf8')),
    );
  } catch {
    terms = null;
  }
  if (!terms) return { ok: false, problem: 'MALFORMED' };

  const publicKey = publicKeys[terms.keyId];
  if (!publicKey) return { ok: false, problem: 'UNKNOWN_KEY' };
  let valid = false;
  try {
    valid = verify(
      null,
      Buffer.from(body, 'ascii'),
      createPublicKey(publicKey),
      Buffer.from(signature, 'base64url'),
    );
  } catch {
    valid = false;
  }
  return valid ? { ok: true, terms } : { ok: false, problem: 'BAD_SIGNATURE' };
}
