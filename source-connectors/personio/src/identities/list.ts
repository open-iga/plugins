import type personioConnector from '../personio-connector.ts';
import { buildAuthHeaders, getAccessToken, PERSONIO_API, safeFetch } from '../utils/client.ts';
import { employmentPageSchema, type PersonPage, personPageSchema } from '../utils/schema.ts';
import { toIdentity } from '../utils/identity.ts';

// ponytail: one employment request per person and no retry delay; lower this on timeouts or rate limits.
const PAGE_SIZE = 25;

const getNextCursor = (page: PersonPage, currentCursor: string | undefined) => {
    const nextLink = page._meta.links.next?.href;

    if (!nextLink) {
        return undefined;
    }

    const cursor = nextLink.match(/[?&]cursor=([^&]+)/)?.[1];
    const nextCursor = cursor && decodeURIComponent(cursor);

    // Fail instead of looping forever, or ending early and making people look like leavers.
    if (!nextCursor || nextCursor === currentCursor) {
        throw new Error('Personio returned a next page link without a new cursor');
    }

    return nextCursor;
};

// https://developer.personio.de/reference/get_v2-persons
const getPersonPage = async (token: string, cursor: string | undefined) => {
    const cursorQuery = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';

    const result = await safeFetch(`${PERSONIO_API}/v2/persons?limit=${PAGE_SIZE}${cursorQuery}`, {
        headers: buildAuthHeaders(token),
        schema: personPageSchema,
    });

    if (!result.ok) {
        throw new Error(`Personio person list failed: ${result.error}`);
    }

    return result.data;
};

// The most recent employment comes first.
// https://developer.personio.de/reference/get_v2-persons-person-id-employments
const getLatestEmployment = async (token: string, personId: string) => {
    const url = `${PERSONIO_API}/v2/persons/${encodeURIComponent(personId)}/employments?limit=1`;
    const result = await safeFetch(url, { headers: buildAuthHeaders(token), schema: employmentPageSchema });

    if (!result.ok) {
        throw new Error(`Personio employment list failed: ${result.error}`);
    }

    return result.data._data[0];
};

export const registerEmployeeList = (plugin: typeof personioConnector) => {
    plugin.registerIdentities('employee', {
        type: 'list',
        description: 'List employees with their status and manager',
        endpoints: [
            { method: 'POST', url: `${PERSONIO_API}/v2/auth/token`, description: 'Get an access token' },
            { method: 'GET', url: `${PERSONIO_API}/v2/persons`, description: 'List persons' },
            {
                method: 'GET',
                url: `${PERSONIO_API}/v2/persons/{personId}/employments`,
                description: 'Read the latest employment of a person',
            },
        ],
        handler: async ({ config, input }) => {
            const token = await getAccessToken(config.PERSONIO_CLIENT_ID, config.PERSONIO_CLIENT_SECRET);
            const page = await getPersonPage(token, input.cursor);

            const identities = [];
            for (const person of page._data) {
                identities.push(toIdentity(person, await getLatestEmployment(token, person.id)));
            }

            const nextCursor = getNextCursor(page, input.cursor);

            return { identities, ...(nextCursor && { nextCursor }) };
        },
    });
};
