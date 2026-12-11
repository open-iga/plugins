import { OpenIgaConnector } from '@open-iga/connector-sdk';
import { registerAccountActionCreation } from './account-actions/create.ts';
import { registerAccountActionDisable } from './account-actions/disable.ts';
import { registerAccountActionEnable } from './account-actions/enable.ts';
import { registerAccountActionDelete } from './account-actions/delete.ts';
import { registerAccountActionRead } from './account-actions/read.ts';
import { registerAccountActionList } from './account-actions/list.ts';
import { registerIamUserGroupsDiscover } from './entitlements/iam-user-groups/discover.ts';
import { registerIamUserGroupGrant } from './entitlements/iam-user-groups/grant.ts';
import { registerIamUserGroupsRevoke } from './entitlements/iam-user-groups/revoke.ts';
import { registerIamUserGroupsRead } from './entitlements/iam-user-groups/read.ts';

export const awsConnector = new OpenIgaConnector({
    type: 'sink',
    name: 'AWS',
    description: 'AWS plugin for OpenIGA core',
    config: [
        { name: 'AWS_REGION', description: 'AWS region', required: true },
        {
            name: 'AWS_ACCESS_KEY_ID',
            description:
                'Access key id of the IAM user that assumes the three handler roles. The user needs no IAM permissions of its own; each role trusts the user by ARN.',
            required: true,
        },
        {
            name: 'AWS_SECRET_ACCESS_KEY',
            description: 'Secret access key for AWS_ACCESS_KEY_ID.',
            required: true,
        },
    ],
    allowedDomains: ['*.amazonaws.com'],
});

registerAccountActionCreation(awsConnector);
registerAccountActionDisable(awsConnector);
registerAccountActionEnable(awsConnector);
registerAccountActionDelete(awsConnector);
registerAccountActionRead(awsConnector);
registerAccountActionList(awsConnector);

registerIamUserGroupsDiscover(awsConnector);
registerIamUserGroupGrant(awsConnector);
registerIamUserGroupsRevoke(awsConnector);
registerIamUserGroupsRead(awsConnector);

export default awsConnector;
