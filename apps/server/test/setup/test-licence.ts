import { generateKeyPairSync } from 'node:crypto';
import {
  encodeLicence,
  keyIdFor,
  type LicenceTerms,
} from '../../src/domain/licensing/licence-codec.js';

/**
 * A signing key made for this test run only (ADR-068). Test apps trust it
 * instead of the real public keys, and every suite runs under an unlimited
 * licence it signed, so a frozen clock never meets the trial's end. The
 * licensing suite takes the licence away to test the trial and the limits.
 */
const pair = generateKeyPairSync('ed25519');
export const TEST_LICENCE_KEY_ID = keyIdFor(pair.publicKey);
export const TEST_LICENCE_KEYS: Readonly<Record<string, string>> = {
  [TEST_LICENCE_KEY_ID]: pair.publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString(),
};

export function testLicence(overrides: Partial<LicenceTerms> = {}): string {
  return encodeLicence(
    {
      format: 1,
      id: 'TEST-UNLIMITED',
      keyId: TEST_LICENCE_KEY_ID,
      licensee: 'SIMS test suite',
      kind: 'COMPLIMENTARY',
      maxUsers: null,
      maxOrganisations: null,
      issuedOn: '2026-01-01',
      expiresOn: null,
      ...overrides,
    },
    pair.privateKey,
  );
}
