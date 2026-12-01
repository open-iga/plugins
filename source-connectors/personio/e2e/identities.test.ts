import { createMockedHost, type MockedHost } from '@open-iga/connector-sdk/test';
import personioConnector from '../src/personio-connector.ts';
import type { Employment, Person } from '../src/utils/schema.ts';

// Stand-in for the Personio API, shaped after the official reference.
const persons: Person[] = [
    { id: '1', email: 'ada@openiga.dev', first_name: 'Ada', last_name: 'Active', status: 'ACTIVE' },
    { id: '2', email: 'nia@openiga.dev', first_name: 'Nia', last_name: 'New', status: 'ACTIVE' },
    { id: '3', email: 'not-an-email', first_name: 'Ina', last_name: 'Inactive', status: 'INACTIVE' },
];

const employmentsByPersonId: Record<string, Employment[]> = {
    '1': [{ status: 'LEAVE', position: { title: 'Engineer' }, employment_end_date: null }],
    '2': [{ status: 'ONBOARDING', supervisor: { id: '1' }, employment_start_date: '2027-01-01' }],
    '3': [],
};

const nextLink = (cursor: string) => ({
    links: { next: { href: `https://api.personio.de/v2/persons?cursor=${cursor}` } },
});

const brokenPages: Record<string, string> = {
    'empty body': '',
    'no data': JSON.stringify({ _meta: { links: {} } }),
    stuck: JSON.stringify({ _data: [], _meta: nextLink('stuck') }),
};

const issueToken = async (request: Request) => {
    const form = new URLSearchParams(await request.text());
    const valid = form.get('client_id') === 'client' && form.get('client_secret') === 's&cret=+';

    return valid ? Response.json({ access_token: 'token' }) : new Response('{}', { status: 400 });
};

const requireToken =
    <Req extends Request>(handler: (request: Req) => Response) =>
    (request: Req) =>
        request.headers.get('authorization') === 'Bearer token'
            ? handler(request)
            : new Response('{}', { status: 401 });

const listPersons = (request: Request) => {
    const cursor = new URL(request.url).searchParams.get('cursor');
    const brokenPage = brokenPages[cursor ?? ''];

    if (brokenPage !== undefined) {
        return new Response(brokenPage);
    }

    return cursor === 'page 2'
        ? Response.json({ _data: persons.slice(2), _meta: { links: {} } })
        : Response.json({ _data: persons.slice(0, 2), _meta: nextLink('page%202') });
};

const listEmployments = (request: Bun.BunRequest<'/v2/persons/:personId/employments'>) =>
    Response.json({ _data: employmentsByPersonId[request.params.personId] });

const startPersonioApi = () =>
    Bun.serve({
        port: 0,
        routes: {
            '/v2/auth/token': { POST: issueToken },
            '/v2/persons': { GET: requireToken(listPersons) },
            '/v2/persons/:personId/employments': { GET: requireToken(listEmployments) },
        },
        fetch: () => new Response('{}', { status: 404 }),
    });

const tenant = { id: 'tenant-1' };

describe('identities.list', () => {
    let server: ReturnType<typeof startPersonioApi>;
    let host: MockedHost;
    let hostWithWrongSecret: MockedHost;

    beforeAll(async () => {
        server = startPersonioApi();
        const connect = (secret: string) =>
            createMockedHost({
                plugin: personioConnector,
                config: { PERSONIO_CLIENT_ID: 'client', PERSONIO_CLIENT_SECRET: secret },
                mockUpstream: server.url.href,
            });
        host = await connect('s&cret=+');
        hostWithWrongSecret = await connect('wrong');
    });

    afterAll(async () => {
        await host.close();
        await hostWithWrongSecret.close();
        await server.stop();
    });

    it('should list the first page with status and manager', async () => {
        const result = await host.callIdentities('employee', 'list', { tenant });

        expect(result).toEqual({
            ok: true,
            output: {
                identities: [
                    {
                        identityId: '1',
                        status: 'active',
                        email: 'ada@openiga.dev',
                        firstname: 'Ada',
                        lastname: 'Active',
                        metadata: { position: 'Engineer' },
                    },
                    {
                        identityId: '2',
                        status: 'pending',
                        email: 'nia@openiga.dev',
                        firstname: 'Nia',
                        lastname: 'New',
                        managerId: '1',
                        metadata: { employmentStartDate: '2027-01-01' },
                    },
                ],
                nextCursor: 'page 2',
            },
        });
    });

    it('should end on the last page and fall back to the person status', async () => {
        const result = await host.callIdentities('employee', 'list', { tenant, cursor: 'page 2' });

        expect(result).toEqual({
            ok: true,
            output: {
                identities: [
                    { identityId: '3', status: 'inactive', firstname: 'Ina', lastname: 'Inactive', metadata: {} },
                ],
            },
        });
    });

    it.each(Object.keys(brokenPages))('should fail the sync on a broken person page: %s', async (cursor) => {
        const result = await host.callIdentities('employee', 'list', { tenant, cursor });

        expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Personio') });
    });

    it('should fail when authentication fails', async () => {
        const result = await hostWithWrongSecret.callIdentities('employee', 'list', { tenant });

        expect(result).toMatchObject({ ok: false, error: expect.stringContaining('authentication failed') });
    });
});
