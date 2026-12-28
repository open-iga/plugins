import { describe, it, expect, beforeAll } from 'bun:test';
import type { TestHost } from '@open-iga/connector-sdk/test';
import { createAwsTestHost } from './aws-test-host.ts';
import { CreateAccessKeyCommand, CreateUserCommand, IAMClient, UpdateAccessKeyCommand } from '@aws-sdk/client-iam';

const tenant = { id: '000000000000' };

const endpoint = () => process.env.AWS_ENDPOINT_URL ?? '';
const credentials = { accessKeyId: 'test', secretAccessKey: 'test' };

describe('account-actions.list', () => {
    let host: TestHost;

    beforeAll(async () => {
        host = await createAwsTestHost({ optionalConfig: { AWS_EMAIL_DOMAIN: 'openiga.dev' } });
    }, 300_000);

    it('should list human and service users', async () => {
        const created = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email: 'Listed.User@Example.com', firstname: 'listed', lastname: 'user' },
            { emailRecipient: 'Listed.User@Example.com' },
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;

        // A user made outside OpenIGA has no email tag and no console access.
        const iamClient = new IAMClient({ region: 'us-east-1', endpoint: endpoint(), credentials });
        const { User } = await iamClient.send(new CreateUserCommand({ UserName: 'jane.doe' }));
        const { User: serviceUser } = await iamClient.send(
            new CreateUserCommand({ UserName: 'deployer', Path: '/service/' }),
        );

        // Access keys give access without a login profile, but only while they are active.
        // https://docs.aws.amazon.com/IAM/latest/APIReference/API_CreateUser.html
        const { User: keyUser } = await iamClient.send(new CreateUserCommand({ UserName: 'key.user@example.com' }));
        // https://docs.aws.amazon.com/IAM/latest/APIReference/API_CreateAccessKey.html
        await iamClient.send(new CreateAccessKeyCommand({ UserName: 'key.user@example.com' }));
        const { User: inactiveKeyUser } = await iamClient.send(new CreateUserCommand({ UserName: 'inactive.key' }));
        const { AccessKey } = await iamClient.send(new CreateAccessKeyCommand({ UserName: 'inactive.key' }));
        // https://docs.aws.amazon.com/IAM/latest/APIReference/API_UpdateAccessKey.html
        await iamClient.send(
            new UpdateAccessKeyCommand({
                UserName: 'inactive.key',
                AccessKeyId: AccessKey!.AccessKeyId,
                Status: 'Inactive',
            }),
        );

        // A tag made outside OpenIGA can have a different case.
        const { User: taggedUser } = await iamClient.send(
            new CreateUserCommand({ UserName: 'tagged', Tags: [{ Key: 'email', Value: 'tagged.user@example.com' }] }),
        );

        const listed = await host.callAccountActions('iam-user', 'list', { tenant });
        expect(listed.ok).toBe(true);
        if (!listed.ok) return;

        expect(listed.output.accounts).toEqual(
            expect.arrayContaining([
                {
                    accountId: created.output.accountId,
                    email: 'Listed.User@Example.com',
                    enabled: true,
                    kind: 'human',
                },
                { accountId: User!.Arn!, email: 'jane.doe@openiga.dev', enabled: false, kind: 'human' },
                { accountId: serviceUser!.Arn!, email: 'deployer@openiga.dev', enabled: false, kind: 'service' },
                { accountId: keyUser!.Arn!, email: 'key.user@example.com', enabled: true, kind: 'human' },
                { accountId: taggedUser!.Arn!, email: 'tagged.user@example.com', enabled: false, kind: 'human' },
                { accountId: inactiveKeyUser!.Arn!, email: 'inactive.key@openiga.dev', enabled: false, kind: 'human' },
            ]),
        );
    });
});
