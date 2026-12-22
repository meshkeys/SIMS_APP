import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { DEMO_PASSWORD, emailFor } from '../../prisma/seed/demo/people.js';
import { createAdminPool } from '../setup/admin-db.js';
import { cookieFrom, createTestApp } from '../setup/create-app.js';
import { loadDemo } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office + system administrator
const ANALYST = emailFor('strategyAnalyst'); // Strategy Office, not an administrator
const HASSAN = emailFor('headDigital'); // Initiative owner
const AUDITOR = emailFor('auditor');
const NEW_PASSWORD = 'a fresh and long passphrase';

describe('Changing a password, and administrators sending reset links (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  const mailer = new FakeMailer();

  const http = () => request(app.getHttpServer());
  const login = (email: string, password = DEMO_PASSWORD) =>
    http().post('/api/v1/auth/login').send({ email, password });
  const signIn = async (email: string, password = DEMO_PASSWORD) => {
    const response = await login(email, password);
    expect(response.status).toBe(200);
    return {
      bearer: response.body.accessToken as string,
      cookie: cookieFrom(response, 'sims_rt')!,
    };
  };
  const change = (bearer: string, body: object) =>
    http()
      .post('/api/v1/auth/change-password')
      .auth(bearer, { type: 'bearer' })
      .send(body);
  const refresh = (cookie: string) =>
    http().post('/api/v1/auth/refresh').set('Cookie', cookie);
  const mailCount = (to: string) =>
    mailer.sent.filter((message) => message.to === to).length;
  const waitForMail = (to: string, count: number) =>
    vi.waitFor(() => expect(mailCount(to)).toBe(count));
  const membershipOf = async (email: string) =>
    (
      await admin.query<{ id: string }>(
        `SELECT m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"
         WHERE u.email = $1`,
        [email],
      )
    ).rows[0]!.id;
  const sendReset = async (as: string, email: string) => {
    const { bearer } = await signIn(as);
    return http()
      .post(`/api/v1/admin/members/${await membershipOf(email)}/password-reset`)
      .auth(bearer, { type: 'bearer' });
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  describe('changing your own password', () => {
    it('names the field when the current password is wrong or the new one is the same or weak', async () => {
      const { bearer } = await signIn(HASSAN);

      const wrong = await change(bearer, {
        currentPassword: 'not my password',
        newPassword: NEW_PASSWORD,
      });
      expect(wrong.status).toBe(400);
      expect(wrong.body.errors[0].path).toBe('currentPassword');

      const same = await change(bearer, {
        currentPassword: DEMO_PASSWORD,
        newPassword: DEMO_PASSWORD,
      });
      expect(same.status).toBe(400);
      expect(same.body.errors[0].path).toBe('newPassword');

      const weak = await change(bearer, {
        currentPassword: DEMO_PASSWORD,
        newPassword: 'short',
      });
      expect(weak.status).toBe(400);
      expect(weak.body.errors[0].path).toBe('newPassword');

      expect((await login(HASSAN)).status).toBe(200);
    });

    it('changes it, keeps this device signed in, signs out the others and emails a notice', async () => {
      const other = await signIn(HASSAN);
      const here = await signIn(HASSAN);

      const done = await change(here.bearer, {
        currentPassword: DEMO_PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      expect(done.status).toBe(204);

      expect((await login(HASSAN)).status).toBe(401);
      expect((await login(HASSAN, NEW_PASSWORD)).status).toBe(200);
      expect((await refresh(here.cookie)).status).toBe(200);
      expect((await refresh(other.cookie)).status).toBe(401);

      await waitForMail(HASSAN, 1);
      expect(mailer.lastTo(HASSAN)!.subject).toBe(
        'Your SIMS password was changed',
      );
      expect(mailer.lastTo(HASSAN)!.text).toContain(
        'every other device was signed out',
      );
      const audit = await admin.query(
        `SELECT 1 FROM "AuditEvent" WHERE action = 'USER_PASSWORD_CHANGED'`,
      );
      expect(audit.rowCount).toBe(1);
    });

    it('needs a signed-in caller', async () => {
      const response = await http()
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: DEMO_PASSWORD, newPassword: NEW_PASSWORD });
      expect(response.status).toBe(401);
    });
  });

  describe('an administrator sending a reset link', () => {
    it('emails the member a 24-hour link that sets a new password', async () => {
      const sent = await sendReset(AMARA, AUDITOR);
      expect(sent.status).toBe(204);

      await waitForMail(AUDITOR, 1);
      const email = mailer.lastTo(AUDITOR)!;
      expect(email.subject).toBe('Reset your SIMS password');
      expect(email.text).toContain('an administrator of');
      expect(email.text).toContain('works once, for 24 hours');
      // Their password is unchanged until they use the link.
      expect((await login(AUDITOR)).status).toBe(200);

      const token = mailer.resetTokenSentTo(AUDITOR);
      const done = await http()
        .post('/api/v1/auth/password-reset/complete')
        .send({ token, password: NEW_PASSWORD });
      expect(done.status).toBe(204);
      expect((await login(AUDITOR, NEW_PASSWORD)).status).toBe(200);

      const audit = await admin.query(
        `SELECT 1 FROM "AuditEvent" WHERE action = 'MEMBER_PASSWORD_RESET_SENT'`,
      );
      expect(audit.rowCount).toBe(1);
    });

    it('sends at most one link a minute to the same person', async () => {
      expect((await sendReset(AMARA, emailFor('coo'))).status).toBe(204);
      const again = await sendReset(AMARA, emailFor('coo'));
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('RESET_RECENTLY_SENT');
    });

    it('is not for yourself, and only administrators send one to an administrator', async () => {
      const self = await sendReset(AMARA, AMARA);
      expect(self.status).toBe(409);
      expect(self.body.code).toBe('RESET_YOURSELF');

      const toAdmin = await sendReset(ANALYST, AMARA);
      expect(toAdmin.status).toBe(403);
      expect(toAdmin.body.code).toBe('ADMIN_ONLY');

      const notAllowed = await sendReset(emailFor('headFinance'), ANALYST);
      expect(notAllowed.status).toBe(403);
    });

    it('refuses a deactivated member', async () => {
      const target = emailFor('productManager');
      await admin.query(
        `UPDATE "Membership" SET status = 'DEACTIVATED' WHERE id = $1`,
        [await membershipOf(target)],
      );
      const response = await sendReset(AMARA, target);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('MEMBER_NOT_ACTIVE');
    });
  });
});
