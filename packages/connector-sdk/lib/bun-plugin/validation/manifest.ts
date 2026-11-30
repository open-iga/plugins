import {
    connectorAccountActionSchema,
    connectorEntitlementSchema,
    connectorIdentitySchema,
    type ConnectorOperation,
} from '../../iga/connector/validation-schema/connector.operation.schema.ts';
import { z } from 'zod/mini';
import type { ConnectorConfig } from '../../iga/connector/validation-schema/connector.config.schema.ts';
import { OpenIgaConnector } from '../../iga/connector/builder.ts';
import {
    type ConnectorSettings,
    type ConnectorType,
    connectorSettingsSchema,
} from '../../iga/connector/validation-schema/connector.settings.schema.ts';

/**
 * Config Template Placeholders regex
 * */
const CONFIG_PLACEHOLDERS = /\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g;

// One primitive (create/enable/.../grant/...) as exposed in the manifest. The managed
// resource and the operation type are the keys, so they are not repeated inside.
type ManifestOperation = Pick<ConnectorOperation, 'description' | 'endpoints' | 'config'>;

// Keyed by managed resource, then by operation type:
//   actions: { "iam-user": { "create": {...}, "enable": {...} } }
type Manifest = {
    type: ConnectorType;
    name: string;
    description: string;
    config: ConnectorConfig;
    allowedDomains: string[];
    actions: Record<string, Record<string, ManifestOperation>>;
    entitlements: Record<string, Record<string, ManifestOperation>>;
    identities: Record<string, Record<string, ManifestOperation>>;
};

/**
 * Every config placeholder in the URL must be defined as required in the config
 * (e.g.) For http:abc.{{domain}}.com, config `domain` must be mentioned as required in the config
 * */
export const validateConfigPlaceHolder = ({
    endpoints,
    config,
}: {
    endpoints: ConnectorOperation['endpoints'];
    config: ConnectorConfig;
}) => {
    const userDefinedConfigSet = new Map(config.map(({ name, required }) => [name, required]));

    for (const { url } of endpoints) {
        for (const match of url.matchAll(CONFIG_PLACEHOLDERS)) {
            // 0 gives the matched value with {{ }} and 1 gives the exact key
            const configKey = match[1];

            if (!configKey) {
                return;
            }

            if (!userDefinedConfigSet.has(configKey)) {
                throw new Error(
                    `${configKey} in ${url} is missing in the config. Make sure to set this either in plugin or handler level config with required = true`,
                );
            }

            if (userDefinedConfigSet.has(configKey) && userDefinedConfigSet.get(configKey) === false) {
                throw new Error(
                    `Every config placeholder must be marked as required. ${configKey} in ${url} is defined as not required.`,
                );
            }
        }
    }
};

// Validates one registry and shapes it as managed resource → operation type → operation.
const buildManifestOperations = ({
    kind,
    registry,
    schema,
    connectorConfig,
}: {
    kind: string;
    registry: Map<string, Map<string, unknown>>;
    schema: typeof connectorAccountActionSchema | typeof connectorEntitlementSchema | typeof connectorIdentitySchema;
    connectorConfig: ConnectorSettings['config'];
}): Record<string, Record<string, ManifestOperation>> => {
    // Null-prototype records: managedResource is an arbitrary key, so `actions["__proto__"]` etc.
    // must not resolve to an inherited value (would drop the op and mutate Object.prototype).
    const operations: Record<string, Record<string, ManifestOperation>> = Object.create(null);

    for (const [managedResource, operationByType] of registry) {
        for (const [type, operation] of operationByType) {
            const result = schema.safeParse(operation);
            if (!result.success) {
                throw new Error(
                    `Validation failed for ${kind} type ${type} in the managed resource ${managedResource}. Reason: ${z.prettifyError(result.error)}`,
                );
            }

            const { endpoints, description, config } = result.data;

            validateConfigPlaceHolder({ endpoints, config: [...connectorConfig, ...(config ?? [])] });
            (operations[managedResource] ??= {})[type] = { endpoints, description, config: config ?? [] };
        }
    }

    return operations;
};

/**
 * There are two levels of validation: build and runtime
 * Build-time validates the registry. Runtime is part of dispatcher that sits between the host and the connector
 * */
export const validateAndGenerateConnectorManifest = (connector: unknown): Manifest => {
    if (!(connector instanceof OpenIgaConnector)) {
        throw new Error(`Default export should be an instance of ${OpenIgaConnector.name}`);
    }

    const settingsResult = z.safeParse(connectorSettingsSchema, connector.settings);
    if (!settingsResult.success) {
        throw new Error(`Validation Failed for connector setting. Reason: ${z.prettifyError(settingsResult.error)}`);
    }

    const { type, name, config, description, allowedDomains } = settingsResult.data;

    // The register methods are typed per connector type; this catches casts and untyped connectors.
    const sinkOperationCount = connector.accountActionsRegistry.size + connector.entitlementRegistry.size;
    const mismatchedCount = type === 'source' ? sinkOperationCount : connector.identityRegistry.size;
    if (mismatchedCount > 0) {
        throw new Error(
            `A ${type} connector cannot register ${type === 'source' ? 'account actions or entitlements' : 'identities'}`,
        );
    }

    return {
        type,
        name,
        description,
        config,
        allowedDomains,
        actions: buildManifestOperations({
            kind: 'action',
            registry: connector.accountActionsRegistry,
            schema: connectorAccountActionSchema,
            connectorConfig: config,
        }),
        entitlements: buildManifestOperations({
            kind: 'entitlement',
            registry: connector.entitlementRegistry,
            schema: connectorEntitlementSchema,
            connectorConfig: config,
        }),
        identities: buildManifestOperations({
            kind: 'identity',
            registry: connector.identityRegistry,
            schema: connectorIdentitySchema,
            connectorConfig: config,
        }),
    };
};
