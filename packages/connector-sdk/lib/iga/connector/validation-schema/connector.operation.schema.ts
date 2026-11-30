import * as z from 'zod/mini';
import { connectorConfigSchema } from './connector.config.schema.ts';

// Build-time validation schema shared by every operation; each kind adds its own `type`.
const operationSchema = z.object({
    description: z.string(),
    endpoints: z.array(
        z.object({
            method: z.enum(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']),
            // If the endpoint depends on the config, template placeholders can be used (e.g.) https://site.{{ REGION }}.domain.com
            url: z
                .string()
                .check(
                    z.regex(/^https?:\/\//, 'Upstream URL must start with http:// or https:// (allow-listed by Host)'),
                ),
            description: z.string().check(z.minLength(1)),
        }),
    ),
    config: z.optional(connectorConfigSchema),
    handler: z.custom<(...args: unknown[]) => unknown>(
        (input) => typeof input === 'function',
        'handler must be a function',
    ),
});

export const connectorAccountActionSchema = z.extend(operationSchema, {
    type: z.enum(['create', 'disable', 'enable', 'delete', 'read', 'list']),
});

export const connectorEntitlementSchema = z.extend(operationSchema, {
    type: z.enum(['discover', 'grant', 'revoke', 'read']),
});

// Identities are registered by source connectors only
export const connectorIdentitySchema = z.extend(operationSchema, { type: z.enum(['list']) });

export type ConnectorOperation = z.infer<typeof operationSchema>;
export type ConnectorAccountAction = z.infer<typeof connectorAccountActionSchema>;
export type ConnectorEntitlement = z.infer<typeof connectorEntitlementSchema>;
export type ConnectorIdentity = z.infer<typeof connectorIdentitySchema>;
