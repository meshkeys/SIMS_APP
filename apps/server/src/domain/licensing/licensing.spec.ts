import { generateKeyPairSync } from 'node:crypto';
import {
  decodeLicence,
  encodeLicence,
  keyIdFor,
  LICENCE_BEGIN,
  LICENCE_END,
  type LicenceTerms,
} from './licence-codec.js';
import { licenceStanding } from './licence-standing.js';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const keyId = keyIdFor(publicKey);
const keys = { [keyId]: publicPem };

const terms: LicenceTerms = {
  format: 1,
  id: 'lic-0001',
  keyId,
  licensee: 'Acme Holdings Ltd',
  kind: 'PAID',
  maxUsers: 50,
  maxOrganisations: 3,
  issuedOn: '2026-12-25',
  expiresOn: '2027-12-31',
};

describe('licence file', () => {
  it('signs terms and reads them back', () => {
    const text = encodeLicence(terms, privateKey);
    expect(text.startsWith(LICENCE_BEGIN)).toBe(true);
    expect(text.trim().endsWith(LICENCE_END)).toBe(true);
    expect(decodeLicence(text, keys)).toEqual({ ok: true, terms });
  });

  it('ignores text around it and broken lines from email', () => {
    const text = encodeLicence(terms, privateKey);
    const pasted = `Dear customer,\r\n\r\n${text.replace(/\n/g, '\r\n  ')}\r\nRegards`;
    expect(decodeLicence(pasted, keys)).toEqual({ ok: true, terms });
  });

  it('refuses terms that were changed after signing', () => {
    const text = encodeLicence(terms, privateKey);
    const [, token] = text.split('\n').join('').split(LICENCE_BEGIN);
    const [body, signature] = token!.split(LICENCE_END)[0]!.split('.');
    const changed = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(body!, 'base64url').toString()),
        maxUsers: 5000,
      }),
    ).toString('base64url');
    const forged = `${LICENCE_BEGIN}\n${changed}.${signature}\n${LICENCE_END}`;
    expect(decodeLicence(forged, keys)).toEqual({
      ok: false,
      problem: 'BAD_SIGNATURE',
    });
  });

  it('refuses a licence signed with a key this build does not trust', () => {
    const other = generateKeyPairSync('ed25519');
    const text = encodeLicence(
      { ...terms, keyId: keyIdFor(other.publicKey) },
      other.privateKey,
    );
    expect(decodeLicence(text, keys)).toEqual({
      ok: false,
      problem: 'UNKNOWN_KEY',
    });
    // Same key id, wrong key: the signature does not check out.
    const posing = encodeLicence(terms, other.privateKey);
    expect(decodeLicence(posing, keys)).toEqual({
      ok: false,
      problem: 'BAD_SIGNATURE',
    });
  });

  it('refuses text that is not a licence', () => {
    expect(decodeLicence('hello', keys).ok).toBe(false);
    expect(
      decodeLicence(`${LICENCE_BEGIN}\nabc\n${LICENCE_END}`, keys),
    ).toEqual({ ok: false, problem: 'MALFORMED' });
  });

  it('will not sign terms that make no sense', () => {
    expect(() =>
      encodeLicence({ ...terms, maxUsers: 0 }, privateKey),
    ).toThrow();
    expect(() =>
      encodeLicence({ ...terms, expiresOn: '2026-02-30' }, privateKey),
    ).toThrow();
    expect(() =>
      encodeLicence({ ...terms, expiresOn: '2026-01-01' }, privateKey),
    ).toThrow();
  });
});

describe('licenceStanding', () => {
  it('runs a 30-day trial from the day the install started', () => {
    expect(licenceStanding(null, '2027-01-01', '2027-01-01')).toEqual({
      state: 'TRIAL',
      readOnly: false,
      endsOn: '2027-01-30',
      daysLeft: 29,
      readOnlyFrom: '2027-01-31',
    });
    expect(licenceStanding(null, '2027-01-01', '2027-01-30').state).toBe(
      'TRIAL',
    );
    expect(licenceStanding(null, '2027-01-01', '2027-01-31')).toMatchObject({
      state: 'LOCKED',
      readOnly: true,
    });
  });

  it('never runs a trial longer than 30 days', () => {
    expect(licenceStanding(null, '2028-01-01', '2027-01-01')).toMatchObject({
      state: 'TRIAL',
      endsOn: '2027-01-30',
      daysLeft: 29,
    });
  });

  it('tells administrators 30 days ahead, then gives 14 days of grace', () => {
    const at = (today: string) => licenceStanding(terms, '2026-01-01', today);
    expect(at('2027-12-01')).toMatchObject({ state: 'ACTIVE', daysLeft: 30 });
    expect(at('2027-12-02')).toMatchObject({
      state: 'ENDING_SOON',
      daysLeft: 29,
      readOnlyFrom: '2028-01-15',
    });
    expect(at('2027-12-31')).toMatchObject({
      state: 'ENDING_SOON',
      daysLeft: 0,
    });
    expect(at('2028-01-01')).toMatchObject({ state: 'GRACE', readOnly: false });
    expect(at('2028-01-14')).toMatchObject({ state: 'GRACE', readOnly: false });
    expect(at('2028-01-15')).toMatchObject({ state: 'LOCKED', readOnly: true });
  });

  it('never ends a licence without an end date', () => {
    expect(
      licenceStanding(
        { ...terms, kind: 'COMPLIMENTARY', expiresOn: null },
        '2020-01-01',
        '2040-06-01',
      ),
    ).toEqual({
      state: 'ACTIVE',
      readOnly: false,
      endsOn: null,
      daysLeft: null,
      readOnlyFrom: null,
    });
  });
});
