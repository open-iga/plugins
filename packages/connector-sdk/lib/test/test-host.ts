import * as path from 'node:path';
import * as z from 'zod/mini';
import { OUT_DIR } from '../cli/compile.ts';
import type { OpenIgaConnector, RuntimeConfig } from '../iga/connector/builder.ts';
import type { handlerInputOutputSchema } from '../iga/connector/validation-schema/connector.account-action-handler.schema.ts';
import type { ConnectorConfig } from '../iga/connector/validation-schema/connector.config.schema.ts';
import type { entitlementHandlerInputOutputSchema } from '../iga/connector/validation-schema/connector.entitlement-handler.schema.ts';
import type { identityHandlerInputOutputSchema } from '../iga/connector/validation-schema/connector.identity-handler.schema.ts';
import type {
    ConnectorAccountAction,
    ConnectorEntitlement,
    ConnectorIdentity,
} from '../iga/connector/validation-schema/connector.operation.schema.ts';
import { prepareConnector, runCli, warmConnector, type Upstreams } from './test-container.ts';

export type TestHostResult<Output> = { ok: true; output: Output } | { ok: false; error: string };

// The email as open-iga renders it from the payload of sendEmail.
export type SentEmail = { to: string; subject: string; body: string };

// The identity email that open-iga gives the operation; sendEmail fails without it.
export type CallOptions = { emailRecipient?: string };

type AccountActionIO<Type extends ConnectorAccountAction['type']> = (typeof handlerInputOutputSchema)[Type];
type EntitlementIO<Type extends ConnectorEntitlement['type']> = (typeof entitlementHandlerInputOutputSchema)[Type];
type IdentityIO<Type extends ConnectorIdentity['type']> = (typeof identityHandlerInputOutputSchema)[Type];

export type TestHost = {
    callAccountActions: <Type extends ConnectorAccountAction['type']>(
        managedResource: string,
        type: Type,
        input: z.infer<AccountActionIO<Type>['input']>,
        options?: CallOptions,
    ) => Promise<TestHostResult<z.infer<AccountActionIO<Type>['output']>>>;
    // `input` is optional so operations with no input fields (e.g. discover) can be called without an empty object
    callEntitlements: <Type extends ConnectorEntitlement['type']>(
        managedResource: string,
        type: Type,
        input?: z.infer<EntitlementIO<Type>['input']>,
        options?: CallOptions,
    ) => Promise<TestHostResult<z.infer<EntitlementIO<Type>['output']>>>;
    callIdentities: <Type extends ConnectorIdentity['type']>(
        managedResource: string,
        type: Type,
        input: z.infer<IdentityIO<Type>['input']>,
        options?: CallOptions,
    ) => Promise<TestHostResult<z.infer<IdentityIO<Type>['output']>>>;
    // Every email that the connector sent through this host, oldest first
    sentEmails: SentEmail[];
};

type Operation = {
    kind: 'account-action' | 'entitlement' | 'identity';
    managedResource: string;
    type: string;
    input: unknown;
    options: CallOptions | undefined;
};

const sentEmailSchema = z.object({
    to: z.string(),
    subject: z.string(),
    body: z.string(),
});

const cliOutputSchema = z.object({
    output: z.unknown(),
    sentEmails: z.array(sentEmailSchema),
});

// Parses and validates the JSON envelope printed by `open-iga connector test`.
const parseCliOutput = <Output>(stdout: string): { output: Output; sentEmails: SentEmail[] } => {
    let raw: unknown;
    try {
        raw = JSON.parse(stdout);
    } catch (error) {
        throw new Error(`Invalid JSON from open-iga CLI: ${error instanceof Error ? error.message : String(error)}`, {
            cause: error,
        });
    }

    const parsed = z.safeParse(cliOutputSchema, raw);
    if (!parsed.success) {
        throw new Error(`Unexpected open-iga CLI output: ${z.prettifyError(parsed.error)}`);
    }

    return { output: parsed.data.output as Output, sentEmails: parsed.data.sentEmails };
};

// The `Error:` lines of open-iga name the cause; the other stderr lines are its logs.
const toErrorMessage = (stderr: string) => {
    const errorLines = stderr
        .split('\n')
        .filter((line) => line.startsWith('Error: '))
        .map((line) => line.slice('Error: '.length));

    return errorLines.length > 0 ? errorLines.join('\n') : stderr.trim();
};

const buildArguments = (wasmPath: string, { kind, managedResource, type, input, options }: Operation) => [
    'connector',
    'test',
    '--wasm',
    wasmPath,
    '--kind',
    kind,
    '--resource',
    managedResource,
    '--action',
    type,
    '--input',
    JSON.stringify(input),
    ...(options?.emailRecipient ? ['--email-recipient', options.emailRecipient] : []),
];

// Picks any declared operation on the connector for a side-effect-free warmup call (rejected on `null` input before
// the handler runs, after open-iga has populated its manifest and compiled-WASM caches).
const findWarmupOperation = <const Config extends ConnectorConfig>(
    plugin: OpenIgaConnector<Config>,
): Operation | undefined => {
    const registries: Array<{ kind: Operation['kind']; map: Map<string, Map<string, unknown>> }> = [
        { kind: 'account-action', map: plugin.accountActionsRegistry },
        { kind: 'entitlement', map: plugin.entitlementRegistry },
        { kind: 'identity', map: plugin.identityRegistry },
    ];

    for (const { kind, map } of registries) {
        for (const [managedResource, actions] of map) {
            const type = actions.keys().next().value;
            if (type) {
                return { kind, managedResource, type, input: null, options: undefined };
            }
        }
    }

    return undefined;
};

/**
 * Runs the compiled connector with `open-iga connector test` in the test container of `setupTestContainer`, the same
 * runtime as the open-iga core: scoped config, egress only over https to the declared endpoints on public addresses,
 * and the memory and time limits. Requests to the hosts in `upstreams` go to the local stand-ins instead.
 */
export const createTestHost = async <const Config extends ConnectorConfig>({
    plugin,
    config,
    upstreams = {},
}: {
    plugin: OpenIgaConnector<Config>;
    // The config of the connector and of its operations, as the env vars of open-iga
    config: RuntimeConfig<Config> & Record<string, string>;
    upstreams?: Upstreams;
}): Promise<TestHost> => {
    const localWasmPath = path.join(process.cwd(), OUT_DIR, `${plugin.settings.name}.wasm`);
    const wasmPath = await prepareConnector(localWasmPath, plugin.settings.name, upstreams);
    const warmupOperation = findWarmupOperation(plugin);
    if (warmupOperation) {
        await warmConnector(localWasmPath, wasmPath, buildArguments(wasmPath, warmupOperation), config);
    }

    const sentEmails: SentEmail[] = [];

    const run = async <Output>(operation: Operation): Promise<TestHostResult<Output>> => {
        const { stdout, stderr, exitCode } = await runCli(buildArguments(wasmPath, operation), config);

        if (exitCode !== 0) {
            return { ok: false, error: toErrorMessage(stderr) };
        }

        const result = parseCliOutput<Output>(stdout);
        sentEmails.push(...result.sentEmails);

        return { ok: true, output: result.output };
    };

    return {
        callAccountActions: (managedResource, type, input, options) =>
            run({ kind: 'account-action', managedResource, type, input, options }),
        callEntitlements: (managedResource, type, input, options) =>
            run({ kind: 'entitlement', managedResource, type, input: input ?? {}, options }),
        callIdentities: (managedResource, type, input, options) =>
            run({ kind: 'identity', managedResource, type, input, options }),
        sentEmails,
    };
};
