import { ListUsersCommand, ListUserTagsCommand, type IAMClient, type User } from '@aws-sdk/client-iam';
import type awsConnector from '../aws-connector.ts';
import { USER_DISCOVERY_ROLE } from '../utils/role-config.ts';
import { buildIamClient } from '../utils/client.ts';
import { IAM_ACTION_ENDPOINTS } from '../utils/aws-endpoints.ts';
import { checkActiveAccessKeyExists, checkLoginProfileExists, EMAIL_TAG, getEmailFromTags } from '../utils/iam.ts';
import { parsePatterns } from '../utils/patterns.ts';

type ToAccountArgs = { iamClient: IAMClient; user: User; emailDomain: string | null; servicePatterns: RegExp[] };

// IAM can return a short page that is truncated, so read pages until the email tag or the last page.
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_ListUserTags.html
const getTaggedEmail = async (iamClient: IAMClient, userName: string): Promise<string | undefined> => {
    let marker: string | undefined;

    do {
        const { Tags, IsTruncated, Marker } = await iamClient.send(
            new ListUserTagsCommand({ UserName: userName, Marker: marker }),
        );
        const email = getEmailFromTags(Tags);

        if (email !== undefined) {
            return email;
        }

        marker = IsTruncated ? Marker : undefined;
    } while (marker);

    return undefined;
};

// Users made outside OpenIGA have no email tag, so the email comes from the user name.
const buildEmail = (userName: string, emailDomain: string | null): string => {
    if (userName.includes('@')) {
        return userName;
    }

    return emailDomain ? `${userName}@${emailDomain}` : '';
};

// A console password or an active access key gives a user access.
const checkUserEnabled = async (iamClient: IAMClient, userName: string): Promise<boolean> =>
    (await checkLoginProfileExists(iamClient, userName)) || (await checkActiveAccessKeyExists(iamClient, userName));

// IAM has no service user flag, so the operator's patterns decide.
const getAccountKind = (user: User, servicePatterns: RegExp[]): 'human' | 'service' =>
    servicePatterns.some((pattern) => pattern.test(user.UserName ?? '') || pattern.test(user.Path ?? ''))
        ? 'service'
        : 'human';

const toAccount = async ({ iamClient, user, emailDomain, servicePatterns }: ToAccountArgs) => {
    const userName = user.UserName!;
    const taggedEmail = await getTaggedEmail(iamClient, userName);

    return {
        accountId: user.Arn!,
        email: taggedEmail ?? buildEmail(userName, emailDomain),
        enabled: await checkUserEnabled(iamClient, userName),
        kind: getAccountKind(user, servicePatterns),
    };
};

export const registerAccountActionList = (plugin: typeof awsConnector) => {
    plugin.registerAccountActions('iam-user', {
        type: 'list',
        description: 'List the IAM users with their email and enabled state',
        endpoints: IAM_ACTION_ENDPOINTS,
        config: [
            USER_DISCOVERY_ROLE,
            {
                name: 'AWS_EMAIL_DOMAIN',
                description: `
                Email domain of IAM users that have no ${EMAIL_TAG} tag, for example "example.com".
                The email is then <user name>@<domain>. If not set, the email of these users is empty.
                A user name that contains "@" is used as the email without the domain.
                Warning: set it only if each user name is the part of the owner's work email before the "@".
                Otherwise an account can match the wrong person, and drift does not report it.
                `
                    .replace(/\s+/g, ' ')
                    .trim(),
                required: false,
            },
            {
                name: 'AWS_SERVICE_USER_PATTERNS',
                description: `
                ';'-separated list of regex patterns that mark service users; a user is a service user
                if any pattern matches its name or path. Set it to an empty value to mark all users as human.
                `
                    .replace(/\s+/g, ' ')
                    .trim(),
                required: false,
                default: '^svc-;^/service/',
            },
        ],
        handler: async ({ config, input }) => {
            const servicePatterns = parsePatterns('AWS_SERVICE_USER_PATTERNS', config.AWS_SERVICE_USER_PATTERNS);
            const iamClient = await buildIamClient({
                config,
                roleArn: config.AWS_USER_DISCOVERY_ROLE,
                roleSessionName: 'openiga-aws-iam-user-list',
            });

            // The AWS marker is the cursor: one page per call.
            // https://docs.aws.amazon.com/IAM/latest/APIReference/API_ListUsers.html
            const { Users, IsTruncated, Marker } = await iamClient.send(new ListUsersCommand({ Marker: input.cursor }));

            const accounts = await Promise.all(
                (Users ?? []).map((user) =>
                    toAccount({ iamClient, user, emailDomain: config.AWS_EMAIL_DOMAIN, servicePatterns }),
                ),
            );

            return {
                accounts,
                ...(IsTruncated && Marker ? { nextCursor: Marker } : {}),
            };
        },
    });
};
