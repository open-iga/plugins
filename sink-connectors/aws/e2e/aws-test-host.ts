import { createTestHost } from '@open-iga/connector-sdk/test';
import { awsConnector } from '../src/aws-connector.ts';
import { ensureMiniStack } from '../test-setup.ts';

// open-iga needs every required config of the connector, as for an onboarded AWS system.
const requiredConfig = {
    AWS_REGION: 'us-east-1',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    AWS_USER_MANAGEMENT_ROLE: 'arn:aws:iam::000000000000:role/openiga-user-management',
    AWS_USER_DISCOVERY_ROLE: 'arn:aws:iam::000000000000:role/openiga-user-discovery',
    AWS_GROUP_DISCOVERY_ROLE: 'arn:aws:iam::000000000000:role/openiga-group-discovery',
    AWS_ENTITLEMENT_MANAGEMENT_ROLE: 'arn:aws:iam::000000000000:role/openiga-entitlement-management',
};

// The hosts that the connector calls in us-east-1, as set up in test-setup.ts. Their requests go to the emulator.
const AWS_HOSTS = ['iam.amazonaws.com', 'sts.us-east-1.amazonaws.com'];

type AwsTestHostOptions = { optionalConfig?: Record<string, string>; omittedConfig?: string[] };

export const createAwsTestHost = async ({ optionalConfig = {}, omittedConfig = [] }: AwsTestHostOptions = {}) => {
    const endpoint = await ensureMiniStack();
    const config = Object.fromEntries(
        Object.entries({ ...requiredConfig, ...optionalConfig }).filter(([name]) => !omittedConfig.includes(name)),
    ) as typeof requiredConfig;

    return createTestHost({
        plugin: awsConnector,
        config,
        upstreams: Object.fromEntries(AWS_HOSTS.map((host) => [host, endpoint])),
    });
};
