import {
    GetLoginProfileCommand,
    GetUserCommand,
    ListAccessKeysCommand,
    NoSuchEntityException,
    type IAMClient,
    type Tag,
} from '@aws-sdk/client-iam';

// IAM has no email field, so the email is saved as a user tag.
export const EMAIL_TAG = 'Email';

// IAM tag keys are not case-sensitive, so a user has at most one email tag.
// https://docs.aws.amazon.com/IAM/latest/UserGuide/id_tags.html
export const getEmailFromTags = (tags: Tag[] | undefined): string | undefined =>
    tags?.find((tag) => tag.Key?.toLowerCase() === EMAIL_TAG.toLowerCase())?.Value;

// Resolves false when the target of the request does not exist.
export const checkTargetExists = async (request: Promise<unknown>): Promise<boolean> => {
    try {
        await request;

        return true;
    } catch (error) {
        if (error instanceof NoSuchEntityException) {
            return false;
        }

        throw error;
    }
};

// https://docs.aws.amazon.com/IAM/latest/APIReference/API_GetUser.html
export const checkUserExists = (iamClient: IAMClient, userName: string): Promise<boolean> =>
    checkTargetExists(iamClient.send(new GetUserCommand({ UserName: userName })));

// A user without a login profile has no console access.
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_GetLoginProfile.html
export const checkLoginProfileExists = (iamClient: IAMClient, userName: string): Promise<boolean> =>
    checkTargetExists(iamClient.send(new GetLoginProfileCommand({ UserName: userName })));

// A user has at most two access keys, so one page is enough.
// https://docs.aws.amazon.com/IAM/latest/APIReference/API_ListAccessKeys.html
export const checkActiveAccessKeyExists = async (iamClient: IAMClient, userName: string): Promise<boolean> => {
    const { AccessKeyMetadata } = await iamClient.send(new ListAccessKeysCommand({ UserName: userName }));

    return AccessKeyMetadata?.some((accessKey) => accessKey.Status === 'Active') ?? false;
};
