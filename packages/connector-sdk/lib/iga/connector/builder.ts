import type {
    ConnectorAccountAction,
    ConnectorEntitlement,
    ConnectorIdentity,
    ConnectorOperation,
} from './validation-schema/connector.operation.schema.ts';
import type { ConnectorConfig } from './validation-schema/connector.config.schema.ts';
import type { handlerInputOutputSchema } from './validation-schema/connector.account-action-handler.schema.ts';
import type { entitlementHandlerInputOutputSchema } from './validation-schema/connector.entitlement-handler.schema.ts';
import type * as z from 'zod/mini';
import type { ConnectorSettings, ConnectorType } from './validation-schema/connector.settings.schema.ts';
import type { identityHandlerInputOutputSchema } from './validation-schema/connector.identity-handler.schema.ts';

type SimplifiedRuntimeConfig<Type> = { [Property in keyof Type]: Type[Property] };
type ConfigWithValue<Config extends ConnectorConfig> = Extract<
    Config[number],
    { required: true } | { default: string }
>;
export type RuntimeConfig<Config extends ConnectorConfig = ConnectorConfig> = SimplifiedRuntimeConfig<
    {
        [Key in ConfigWithValue<Config>['name']]: string;
    } & {
        [Key in Exclude<Config[number], ConfigWithValue<Config>>['name']]: string | null;
    }
>;

// Shape shared by every operation; the handler is typed by the schemas of its operation type.
type Operation<
    Type,
    Schema extends { input: z.ZodMiniType; output: z.ZodMiniType },
    Config extends ConnectorConfig,
    ActionConfig extends ConnectorConfig,
> = Pick<ConnectorOperation, 'description' | 'endpoints'> & {
    type: Type;
    config?: ActionConfig;
    handler: (context: {
        input: z.infer<Schema['input']>;
        config: Readonly<SimplifiedRuntimeConfig<RuntimeConfig<Config> & RuntimeConfig<ActionConfig>>>;
    }) => z.infer<Schema['output']> | Promise<z.infer<Schema['output']>>;
};

export type AccountAction<
    Config extends ConnectorConfig = ConnectorConfig,
    ActionConfig extends ConnectorConfig = [],
    Type extends ConnectorAccountAction['type'] = ConnectorAccountAction['type'],
> = Operation<Type, (typeof handlerInputOutputSchema)[Type], Config, ActionConfig>;

export type Entitlement<
    Config extends ConnectorConfig = ConnectorConfig,
    ActionConfig extends ConnectorConfig = [],
    Type extends ConnectorEntitlement['type'] = ConnectorEntitlement['type'],
> = Operation<Type, (typeof entitlementHandlerInputOutputSchema)[Type], Config, ActionConfig>;

export type Identity<
    Config extends ConnectorConfig = ConnectorConfig,
    ActionConfig extends ConnectorConfig = [],
    Type extends ConnectorIdentity['type'] = ConnectorIdentity['type'],
> = Operation<Type, (typeof identityHandlerInputOutputSchema)[Type], Config, ActionConfig>;

// Keyed managed resource → operation type → operation, mirroring the manifest shape.
type Registry<Registered> = Map<string, Map<string, Registered>>;

const addToRegistry = <Registered extends { type: string }>(
    registry: Registry<Registered>,
    managedResource: string,
    operation: Registered,
) => {
    const operationByType = registry.get(managedResource) ?? new Map<string, Registered>();
    operationByType.set(operation.type, operation);
    registry.set(managedResource, operationByType);
};

export class OpenIgaConnector<const Config extends ConnectorConfig, const Kind extends ConnectorType = ConnectorType> {
    readonly accountActionsRegistry: Registry<AccountAction<Config, ConnectorConfig>> = new Map();
    readonly entitlementRegistry: Registry<Entitlement<Config, ConnectorConfig>> = new Map();
    readonly identityRegistry: Registry<Identity<Config, ConnectorConfig>> = new Map();

    constructor(readonly settings: Omit<ConnectorSettings, 'config' | 'type'> & { type: Kind; config: Config }) {}

    registerAccountActions<
        const ActionConfig extends ConnectorConfig = [],
        const Type extends ConnectorAccountAction['type'] = ConnectorAccountAction['type'],
    >(
        this: OpenIgaConnector<Config, 'sink'>,
        managedResource: string,
        action: AccountAction<Config, ActionConfig, Type>,
    ) {
        // The registry is type-erased over Type/ActionConfig; the dispatcher validates at runtime
        addToRegistry(
            this.accountActionsRegistry,
            managedResource,
            action as unknown as AccountAction<Config, ConnectorConfig>,
        );

        return this;
    }

    registerEntitlements<
        const ActionConfig extends ConnectorConfig = [],
        const Type extends ConnectorEntitlement['type'] = ConnectorEntitlement['type'],
    >(
        this: OpenIgaConnector<Config, 'sink'>,
        managedResource: string,
        entitlement: Entitlement<Config, ActionConfig, Type>,
    ) {
        addToRegistry(
            this.entitlementRegistry,
            managedResource,
            entitlement as unknown as Entitlement<Config, ConnectorConfig>,
        );

        return this;
    }

    registerIdentities<
        const ActionConfig extends ConnectorConfig = [],
        const Type extends ConnectorIdentity['type'] = ConnectorIdentity['type'],
    >(
        this: OpenIgaConnector<Config, 'source'>,
        managedResource: string,
        identity: Identity<Config, ActionConfig, Type>,
    ) {
        addToRegistry(this.identityRegistry, managedResource, identity as unknown as Identity<Config, ConnectorConfig>);

        return this;
    }
}
