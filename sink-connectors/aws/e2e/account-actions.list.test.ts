import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createMockedHost, type MockedHost } from '@open-iga/connector-sdk/test';
import { CreateUserCommand, IAMClient } from '@aws-sdk/client-iam';
import { awsConnector } from '../src/aws-connector.ts';

const tenant = { id: '000000000000' };

const endpoint = () => process.env.AWS_ENDPOINT_URL ?? '';
const credentials = { accessKeyId: 'test', secretAccessKey: 'test' };

describe('account-actions.list', () => {
    let host: MockedHost;

    beforeAll(async () => {
        host = await createMockedHost({
            plugin: awsConnector,
            config: {
                AWS_REGION: 'us-east-1',
                AWS_ACCESS_KEY_ID: 'test',
                AWS_SECRET_ACCESS_KEY: 'test',
                AWS_USER_MANAGEMENT_ROLE: 'arn:aws:iam::000000000000:role/openiga-user-management',
                AWS_USER_DISCOVERY_ROLE: 'arn:aws:iam::000000000000:role/openiga-user-discovery',
                AWS_EMAIL_DOMAIN: 'openiga.dev',
            },
            mockUpstream: endpoint(),
        });
    });

    afterAll(async () => {
        await host.close();
    });

    it('should list human and service users', async () => {
        const created = await host.callAccountActions('iam-user', 'create', {
            tenant,
            email: 'Listed.User@Example.com',
            firstname: 'listed',
            lastname: 'user',
        });
        expect(created.ok).toBe(true);
        if (!created.ok) return;

        // A user made outside OpenIGA has no email tag and no console access.
        const iamClient = new IAMClient({ region: 'us-east-1', endpoint: endpoint(), credentials });
        const { User } = await iamClient.send(new CreateUserCommand({ UserName: 'jane.doe' }));
        const { User: serviceUser } = await iamClient.send(
            new CreateUserCommand({ UserName: 'deployer', Path: '/service/' }),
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
            ]),
        );
    });
});
