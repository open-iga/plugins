import { describe, it, expect, beforeAll } from 'bun:test';
import type { TestHost } from '@open-iga/connector-sdk/test';
import { createAwsTestHost } from './aws-test-host.ts';
import { CreateGroupCommand, IAMClient } from '@aws-sdk/client-iam';

const tenant = { id: '000000000000' };

const endpoint = () => process.env.AWS_ENDPOINT_URL ?? '';
const credentials = { accessKeyId: 'test', secretAccessKey: 'test' };

describe('entitlements', () => {
    let host: TestHost;

    beforeAll(async () => {
        host = await createAwsTestHost({ optionalConfig: { AWS_GROUP_EXCLUDE_PATTERNS: '^ci-;^temp-' } });

        // Seed assignable groups plus one internal group excluded by the operator regex.
        const iamClient = new IAMClient({ region: 'us-east-1', endpoint: endpoint(), credentials });

        for (const groupName of ['ReadOnly', 'Admins', 'ci-deployer']) {
            await iamClient.send(new CreateGroupCommand({ GroupName: groupName, Path: '/' }));
        }
    }, 300_000);

    it('should discover user groups, excluding operator-filtered ones', async () => {
        const result = await host.callEntitlements('iam-user-group', 'discover', { tenant });
        expect(result.ok).toBe(true);
        if (!result.ok) return;

        const names = result.output.entitlements.map((e) => e.name);
        expect(names).toContain('ReadOnly');
        expect(names).toContain('Admins');
        // Excluded by the operator regex config.
        expect(names).not.toContain('ci-deployer'); // ^ci-

        // Each entitlement's id is the group ARN.
        const readOnly = result.output.entitlements.find((e) => e.name === 'ReadOnly');
        expect(readOnly?.entitlementId).toContain(':group/ReadOnly');
    });

    it('should grant, read, and revoke a group membership for a user', async () => {
        // A user to receive the entitlement.
        const created = await host.callAccountActions(
            'iam-user',
            'create',
            { tenant, email: 'grant.target@openiga.dev', firstname: 'grant', lastname: 'target' },
            { emailRecipient: 'grant.target@openiga.dev' },
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        const userArn = created.output.accountId;

        // Discover to get a real group ARN to grant.
        const discovered = await host.callEntitlements('iam-user-group', 'discover', { tenant });
        expect(discovered.ok).toBe(true);
        if (!discovered.ok) return;
        const groupArn = discovered.output.entitlements.find((e) => e.name === 'ReadOnly')!.entitlementId;

        // Grant — the user is added to the group.
        const granted = await host.callEntitlements('iam-user-group', 'grant', {
            tenant,
            accountId: userArn,
            entitlementId: groupArn,
        });
        expect(granted.ok).toBe(true);
        if (granted.ok) expect(granted.output.granted).toBe(true);

        // Read (drift detection) — the group ARN is reported back.
        const readGranted = await host.callEntitlements('iam-user-group', 'read', { tenant, accountId: userArn });
        expect(readGranted.ok).toBe(true);
        if (readGranted.ok) expect(readGranted.output.entitlementIds).toContain(groupArn);

        // Revoke — the user is removed from the group.
        const revoked = await host.callEntitlements('iam-user-group', 'revoke', {
            tenant,
            accountId: userArn,
            entitlementId: groupArn,
        });
        expect(revoked.ok).toBe(true);
        if (revoked.ok) expect(revoked.output.revoked).toBe(true);

        // Read after revoke — no longer reported.
        const readRevoked = await host.callEntitlements('iam-user-group', 'read', { tenant, accountId: userArn });
        expect(readRevoked.ok).toBe(true);
        if (readRevoked.ok) expect(readRevoked.output.entitlementIds).not.toContain(groupArn);
    });
});
