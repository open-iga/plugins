import type { TestHost } from '@open-iga/connector-sdk/test';
import { createAwsTestHost } from './aws-test-host.ts';
import { GetLoginProfileCommand, IAMClient } from '@aws-sdk/client-iam';

const tenant = { id: '000000000000' };

describe('account-actions.create', () => {
    let host: TestHost;

    beforeAll(async () => {
        host = await createAwsTestHost();
    }, 300_000);

    it('should create an iam user with temporary credentials', async () => {
        const email = `test.user@openiga.dev`;
        const result = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email, firstname: 'test', lastname: 'user' },
            { emailRecipient: email },
        );

        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(typeof result.output.accountId).toBe('string');
            expect(result.output.accountId.length).toBeGreaterThan(0);
        }

        // The connector must deliver credentials via the Host email capability.
        const sent = host.sentEmails.at(-1)!;
        expect(sent.to).toBe(email);
        expect(sent.subject).toBe('Your AWS account is ready');
        expect(sent.body).toMatch(/^Sign-in URL: https:\/\/\d+\.signin\.aws\.amazon\.com\/console$/m);
        expect(sent.body).toMatch(/^Password: \S+$/m);
        expect(sent.body).toContain('You must set a new password');

        // Prove console access was actually provisioned: the login profile exists in the
        // emulator with the forced-reset flag. The console password itself is write-only and
        // can't be read back — verifying the profile is the strongest no-real-AWS check.
        const userName = 'test.user';
        const iamClient = new IAMClient({
            region: 'us-east-1',
            endpoint: process.env.AWS_ENDPOINT_URL ?? '',
            credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
        });
        const { LoginProfile } = await iamClient.send(new GetLoginProfileCommand({ UserName: userName }));
        expect(LoginProfile?.UserName).toBe(userName);
        expect(LoginProfile?.PasswordResetRequired).toBe(true);
    });

    it('should return the existing user without creating a new one for a duplicate email', async () => {
        const email = `test.dup-user@openiga.dev`;
        const firstname = 'test';
        const lastname = 'dup-user';

        const first = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email, firstname, lastname },
            { emailRecipient: email },
        );
        expect(first.ok).toBe(true);
        // for type-safety
        if (!first.ok) return;
        expect(first.output.created).toBe(true);

        const emailsBefore = host.sentEmails.length;
        const second = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email, firstname, lastname },
            { emailRecipient: email },
        );

        expect(second.ok).toBe(true);
        if (second.ok) {
            expect(second.output).toEqual({ accountId: first.output.accountId, created: false });
        }
        // No new password is sent for an existing user
        expect(host.sentEmails.length).toBe(emailsBefore);
    });

    it('should fail instead of reporting success when the existing user has no console access', async () => {
        const email = 'no.access@openiga.dev';
        const created = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email, firstname: 'no', lastname: 'access' },
            { emailRecipient: email },
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        await host.callAccountActions('iam-user', 'disable', { tenant, accountId: created.output.accountId });

        const again = await host.callAccountActions('iam-user', 'create', {
            tenant,
            email,
            firstname: 'no',
            lastname: 'access',
        });

        expect(again.ok).toBe(false);
        if (!again.ok) {
            expect(again.error).toContain('without console access');
        }
    });

    it('should not adopt an existing user that belongs to a different email', async () => {
        const first = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email: 'same.name@openiga.dev', firstname: 'a', lastname: 'b' },
            { emailRecipient: 'same.name@openiga.dev' },
        );
        expect(first.ok).toBe(true);

        // Same IAM username (the email's first part), different person
        const second = await host.callAccountActions('iam-user', 'create', {
            tenant,
            email: 'same.name@other.dev',
            firstname: 'c',
            lastname: 'd',
        });

        expect(second.ok).toBe(false);
        if (!second.ok) {
            expect(second.error).toContain('not tagged');
        }
    });

    it('should reject invalid input before calling the upstream', async () => {
        const result = await host.callAccountActions('iam-user', 'create', {
            tenant,
            email: 'not-an-email',
            firstname: 'Foo',
            lastname: 'Bar',
        });

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain('validation');
        }
    });

    it('should fail when a required action config is missing', async () => {
        const hostWithoutRole = await createAwsTestHost({ omittedConfig: ['AWS_USER_MANAGEMENT_ROLE'] });

        const result = await hostWithoutRole.callAccountActions('iam-user', 'create', {
            tenant,
            email: 'no-role@openiga.dev',
            firstname: 'Foo',
            lastname: 'Bar',
        });

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain('AWS_USER_MANAGEMENT_ROLE');
        }
    });
});
