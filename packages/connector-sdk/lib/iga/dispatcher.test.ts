import { describe, it, expect, beforeEach } from 'bun:test';
import { createRuntimeDispatcher } from './dispatcher.ts';
import { type AccountAction, OpenIgaConnector } from './connector/builder.ts';
import type { ConnectorConfig } from './connector/validation-schema/connector.config.schema.ts';

/**
 * The dispatcher talks to the Extism host via the `Host` and `Config` globals.
 * They are stubbed here so the handler runs under Bun without the WASM runtime.
 */
let hostInput = '';
let hostOutput = '';

const setHostInput = (value: unknown) => {
    hostInput = JSON.stringify(value);
};

const readHostOutput = () => JSON.parse(hostOutput);

const validInput = {
    tenant: { id: 'tenant-1' },
    email: 'test.user@openiga.dev',
    firstname: 'test',
    lastname: 'user',
};

const buildPlugin = (
    handler: AccountAction<ConnectorConfig, [], 'create'>['handler'] = () => ({ accountId: 'user-1', created: true }),
    config: ConnectorConfig = [],
) =>
    new OpenIgaConnector({
        type: 'sink',
        name: 'connector',
        description: 'desc',
        config,
        allowedDomains: ['domain.com'],
    }).registerAccountActions('iam-user', {
        type: 'create',
        description: 'create user',
        endpoints: [{ method: 'POST', url: 'https://domain.com', description: 'endpoint' }],
        handler,
    });

const routing = { __kind: 'account-action', __managedResource: 'iam-user', __type: 'create' } as const;

describe('createRuntimeDispatcher', () => {
    beforeEach(() => {
        hostInput = '';
        hostOutput = '';

        (globalThis as any).Host = {
            inputString: () => hostInput,
            outputString: (value: string) => {
                hostOutput = value;
            },
        };
    });

    it('should throw error if the routing fields are not provided by the host', async () => {
        const dispatch = createRuntimeDispatcher(buildPlugin());
        setHostInput({ ...validInput });

        const code = await dispatch();

        expect(code).toBe(1);
        expect(readHostOutput().error).toMatch(/Dispatcher internals validation error/);
    });

    it('should throw error if the routing target is missing in the registry', async () => {
        const dispatch = createRuntimeDispatcher(buildPlugin());
        setHostInput({
            __kind: 'account-action',
            __managedResource: 'unknown',
            __type: 'create',
            config: {},
            input: validInput,
        });

        const code = await dispatch();

        expect(code).toBe(1);
        expect(readHostOutput().error).toMatch(/No account-action registered for "create" on "unknown"/);
    });

    it('should throw error if the input in handler is invalid', async () => {
        const dispatch = createRuntimeDispatcher(buildPlugin());
        // email is not a valid email address
        setHostInput({
            ...routing,
            config: {},
            input: { tenant: { id: 'tenant-1' }, email: 'not-an-email', firstname: 'test', lastname: 'user' },
        });

        const code = await dispatch();

        expect(code).toBe(1);
        expect(readHostOutput().error).toMatch(/Host input validation error/);
    });

    it('should throw error if the required config from the connector is missing', async () => {
        const dispatch = createRuntimeDispatcher(
            buildPlugin(
                () => ({ accountId: 'user-1' }) as never,
                [{ name: 'REGION', description: 'region', required: true }],
            ),
        );
        setHostInput({ ...routing, config: {}, input: validInput });
        // REGION intentionally left out of the envelope config

        const code = await dispatch();

        expect(code).toBe(1);
        expect(readHostOutput().error).toMatch(/Config "REGION" is required but missing/);
    });

    it('should use the config default when the Host does not send the key', async () => {
        const configs: unknown[] = [];
        const dispatch = createRuntimeDispatcher(
            buildPlugin(
                ({ config }) => {
                    configs.push(config);

                    return { accountId: 'user-1', created: true };
                },
                [
                    { name: 'PATTERN', description: 'pattern', required: false, default: '^svc-' },
                    { name: 'PREFIX', description: 'prefix', required: false, default: 'app-' },
                ],
            ),
        );
        setHostInput({ ...routing, config: { PREFIX: '' }, input: validInput });

        const code = await dispatch();

        expect(code).toBe(0);
        expect(configs).toEqual([{ PATTERN: '^svc-', PREFIX: '' }]);
    });

    it('should keep the connector default when an action declares the same config without a default', async () => {
        const configs: unknown[] = [];
        const plugin = new OpenIgaConnector({
            type: 'sink',
            name: 'connector',
            description: 'desc',
            config: [{ name: 'PREFIX', description: 'prefix', required: false, default: 'app-' }],
            allowedDomains: ['domain.com'],
        }).registerAccountActions('iam-user', {
            type: 'create',
            description: 'create user',
            endpoints: [{ method: 'POST', url: 'https://domain.com', description: 'endpoint' }],
            config: [{ name: 'PREFIX', description: 'prefix', required: false }],
            handler: ({ config }) => {
                configs.push(config);

                return { accountId: 'user-1', created: true };
            },
        });
        setHostInput({ ...routing, config: {}, input: validInput });

        const code = await createRuntimeDispatcher(plugin)();

        expect(code).toBe(0);
        expect(configs).toEqual([{ PREFIX: 'app-' }]);
    });

    it('should throw error if the output from handler is not valid', async () => {
        // handler returns an object missing the required `id`
        const dispatch = createRuntimeDispatcher(buildPlugin(() => ({}) as never));
        setHostInput({ ...routing, config: {}, input: validInput });

        const code = await dispatch();

        expect(code).toBe(1);
        expect(readHostOutput().error).toMatch(/Plugin response validation error/);
    });

    it('should return the validated handler output on success', async () => {
        const dispatch = createRuntimeDispatcher(
            buildPlugin(
                ({ config, input }) => {
                    expect(config).toEqual({ REGION: 'us-east-1' });
                    expect(input.email).toBe(validInput.email);
                    return {
                        accountId: 'user-1',
                        created: false,
                        metadata: { region: (config as { REGION: string }).REGION },
                    } as never;
                },
                [{ name: 'REGION', description: 'region', required: true }],
            ),
        );
        setHostInput({ ...routing, config: { REGION: 'us-east-1' }, input: validInput });

        const code = await dispatch();

        expect(code).toBe(0);
        expect(readHostOutput()).toEqual({ accountId: 'user-1', created: false, metadata: { region: 'us-east-1' } });
    });

    it('should dispatch a paged account list', async () => {
        const plugin = new OpenIgaConnector({
            type: 'sink',
            name: 'connector',
            description: 'desc',
            config: [],
            allowedDomains: ['domain.com'],
        }).registerAccountActions('iam-user', {
            type: 'list',
            description: 'list users',
            endpoints: [{ method: 'GET', url: 'https://domain.com', description: 'endpoint' }],
            handler: ({ input }) => {
                expect(input.cursor).toBe('p1');
                return {
                    accounts: [{ accountId: 'user-1', email: 'a@b.co', enabled: true, kind: 'human' }],
                    nextCursor: 'p2',
                };
            },
        });
        setHostInput({
            __kind: 'account-action',
            __managedResource: 'iam-user',
            __type: 'list',
            config: {},
            input: { tenant: { id: 'tenant-1' }, cursor: 'p1' },
        });

        const code = await createRuntimeDispatcher(plugin)();

        expect(code).toBe(0);
        expect(readHostOutput().nextCursor).toBe('p2');
    });

    it('should dispatch a paged identity list', async () => {
        const plugin = new OpenIgaConnector({
            type: 'source',
            name: 'connector',
            description: 'desc',
            config: [],
            allowedDomains: ['domain.com'],
        }).registerIdentities('employee', {
            type: 'list',
            description: 'list employees',
            endpoints: [{ method: 'GET', url: 'https://domain.com', description: 'endpoint' }],
            handler: ({ input }) => ({
                identities: [{ identityId: 'e-1', status: 'pending', firstname: 'test', lastname: 'user' }],
                nextCursor: `${input.cursor}-next`,
            }),
        });
        setHostInput({
            __kind: 'identity',
            __managedResource: 'employee',
            __type: 'list',
            config: {},
            input: { tenant: { id: 'tenant-1' }, cursor: 'p1' },
        });

        const code = await createRuntimeDispatcher(plugin)();

        expect(code).toBe(0);
        expect(readHostOutput()).toMatchObject({ identities: [{ identityId: 'e-1' }], nextCursor: 'p1-next' });
    });
});
