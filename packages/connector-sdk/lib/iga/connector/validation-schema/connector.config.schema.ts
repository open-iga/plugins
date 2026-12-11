import * as z from 'zod/mini';

export const connectorConfigSchema = z.array(
    z
        .object({
            name: z.string().check(z.minLength(1)),
            description: z.string().check(z.minLength(1)),
            required: z.boolean(),
            default: z.optional(z.string()),
        })
        .check(
            z.refine((entry) => !(entry.required && entry.default !== undefined), {
                message: 'A required config cannot have a default',
            }),
        ),
);

export type ConnectorConfig = z.infer<typeof connectorConfigSchema>;
