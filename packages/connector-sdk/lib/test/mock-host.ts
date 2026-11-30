// Bun's extism build has supportsWasiPreview1: false, so the Node ESM build is
// required. Resolve via require.resolve — the package's `exports` map blocks deep
// subpath imports, and a hardcoded relative node_modules path breaks under
// isolated (symlinked) install layouts.
import { createRequire } from 'node:module';
import type { OpenIgaConnector, RuntimeConfig } from '../iga/connector/builder.ts';
import * as path from 'node:path';
import { OUT_DIR } from '../cli/compile.ts';
import type { ConnectorConfig } from '../iga/connector/validation-schema/connector.config.schema.ts';
import type {
    ConnectorAccountAction,
    ConnectorEntitlement,
    ConnectorIdentity,
    ConnectorOperation,
} from '../iga/connector/validation-schema/connector.operation.schema.ts';
import { z } from 'zod/mini';
import type { handlerInputOutputSchema } from '../iga/connector/validation-schema/connector.account-action-handler.schema.ts';
import type { entitlementHandlerInputOutputSchema } from '../iga/connector/validation-schema/connector.entitlement-handler.schema.ts';
import type { identityHandlerInputOutputSchema } from '../iga/connector/validation-schema/connector.identity-handler.schema.ts';
import type { LogLevel } from '@extism/extism';
import { createFetchProxy } from './mock-fetch.ts';
import { emailPayloadSchema, type EmailPayload } from '../iga/capabilities/email.schema.ts';

export type MockedHostResult<Type extends ConnectorAccountAction['type']> =
    | { ok: true; output: z.infer<(typeof handlerInputOutputSchema)[Type]['output']> }
    | { ok: false; error: string };

export type MockedEntitlementResult<Type extends ConnectorEntitlement['type']> =
    | { ok: true; output: z.infer<(typeof entitlementHandlerInputOutputSchema)[Type]['output']> }
    | { ok: false; error: string };

export type MockedIdentityResult<Type extends ConnectorIdentity['type']> =
    | { ok: true; output: z.infer<(typeof identityHandlerInputOutputSchema)[Type]['output']> }
    | { ok: false; error: string };

export type MockedHost = {
    callAccountActions: <Type extends ConnectorAccountAction['type']>(
        managedResource: string,
        type: Type,
        // Validation is performed by the dispatcher
        input: z.infer<(typeof handlerInputOutputSchema)[Type]['input']>,
    ) => Promise<MockedHostResult<Type>>;
    // `input` is optional so operations with no input fields (e.g. discover) can be called
    // without passing an empty object; grant/revoke inputs are still validated by the dispatcher.
    callEntitlements: <Type extends ConnectorEntitlement['type']>(
        managedResource: string,
        type: Type,
        input?: z.infer<(typeof entitlementHandlerInputOutputSchema)[Type]['input']>,
    ) => Promise<MockedEntitlementResult<Type>>;
    callIdentities: <Type extends ConnectorIdentity['type']>(
        managedResource: string,
        type: Type,
        input: z.infer<(typeof identityHandlerInputOutputSchema)[Type]['input']>,
    ) => Promise<MockedIdentityResult<Type>>;
    hostFunctions: {
        sentEmails: EmailPayload[];
    };
    close: () => Promise<void>;
};

// TODO: best would be to consume the execution plane from the core. Replace this in the future
export const createMockedHost = async <const Config extends ConnectorConfig>({
    plugin,
    config,
    logLevel,
    mockUpstream,
}: {
    plugin: OpenIgaConnector<Config>;
    /**
     * Both plugin config and handler config.
     * Make sure to provide valid config here. Dispatcher would fail if some of the required configs are missing
     * */
    config: RuntimeConfig<Config> & Record<string, string>;
    mockUpstream: string;
    logLevel?: LogLevel;
}): Promise<MockedHost> => {
    const wasmPath = path.join(process.cwd(), OUT_DIR, `${plugin.settings.name}.wasm`);
    const proxy = createFetchProxy(mockUpstream, config);

    const require = createRequire(import.meta.url);
    const extismEsmMod = path.join(path.dirname(require.resolve('@extism/extism')), '..', 'esm', 'mod.js');
    const { createPlugin } = (await import(extismEsmMod)) as typeof import('@extism/extism');

    // Records what the connector passed to the Host email capability so tests can assert on it.
    const sentEmails: EmailPayload[] = [];

    const wasmPlugin = await createPlugin(wasmPath, {
        useWasi: true,
        logLevel: logLevel ?? 'info',
        // Config is delivered per invocation in the dispatch envelope, not as ambient Extism config.
        functions: {
            // Namespace must match the guest import (extism:host/user).
            'extism:host/user': {
                // Guest passes the payload by memory offset; read it, record it, report success (0).
                // Mirrors the core Host `fetch`: JSON {url, method, headers, body} in, JSON {status, body, error?} out.
                // A denied or failed request comes back as `error` rather than throwing into the guest.
                fetch: async (callContext, offset: bigint) => {
                    const request = callContext.read(offset)?.json() as
                        | { url: string; method?: string; headers?: Record<string, string>; body?: string }
                        | undefined;
                    if (!request) return 0n;
                    try {
                        const { url, method, headers, body } = request;
                        const response = await proxy.fetch(url, {
                            ...(method && { method }),
                            ...(headers && { headers }),
                            ...(body && { body }),
                        });
                        return callContext.store(
                            JSON.stringify({ status: response.status, body: await response.text() }),
                        );
                    } catch (err) {
                        return callContext.store(
                            JSON.stringify({
                                status: 403,
                                body: '',
                                error: err instanceof Error ? err.message : String(err),
                            }),
                        );
                    }
                },
                sendEmail: (callContext, offset: bigint) => {
                    const raw = callContext.read(offset)?.json();
                    // Mirror the real Host: reject anything that isn't a valid structured payload
                    const parsed = emailPayloadSchema.safeParse(raw);
                    if (!parsed.success) return 1n;
                    sentEmails.push(parsed.data);
                    return 0n;
                },
            },
        },
    });

    const dispatch = async (
        kind: 'account-action' | 'entitlement' | 'identity',
        registry: Map<string, Map<string, { endpoints: ConnectorOperation['endpoints'] }>>,
        managedResource: string,
        type: string,
        input: unknown,
    ) => {
        proxy.setAllowedEndpoint(registry.get(managedResource)?.get(type)?.endpoints ?? []);

        const out = await wasmPlugin.call(
            'dispatch',
            JSON.stringify({
                __kind: kind,
                __managedResource: managedResource,
                __type: type,
                config,
                input,
            }),
        );
        if (!out) {
            return { ok: false as const, error: 'no output' };
        }

        const parsed = out.json();

        return 'error' in parsed
            ? { ok: false as const, error: String(parsed.error) }
            : { ok: true as const, output: parsed };
    };

    return {
        callAccountActions: (managedResource, type, input) =>
            dispatch('account-action', plugin.accountActionsRegistry, managedResource, type, input),
        callEntitlements: (managedResource, type, input) =>
            dispatch('entitlement', plugin.entitlementRegistry, managedResource, type, input ?? {}),
        callIdentities: (managedResource, type, input) =>
            dispatch('identity', plugin.identityRegistry, managedResource, type, input),

        hostFunctions: { sentEmails },
        close: () => wasmPlugin.close(),
    };
};
