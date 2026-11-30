import * as z from 'zod/mini';
import { tenantSchema } from './connector.tenant.schema.ts';

const metadataSchema = z.optional(z.record(z.string(), z.json()));

// Lists the people in the source one page at a time; keep calling with `nextCursor` until it is missing.
const listHandlerSchema = {
    input: z.object({ tenant: tenantSchema, cursor: z.optional(z.string()) }),
    output: z.object({
        identities: z.array(
            z.object({
                // stable id in the source, never the email
                identityId: z.string(),
                // pending: not started yet
                status: z.enum(['pending', 'active', 'inactive']),
                // a new hire may not have one yet
                email: z.optional(z.email()),
                firstname: z.string(),
                lastname: z.string(),
                // identityId of the manager
                managerId: z.optional(z.string()),
                metadata: metadataSchema,
            }),
        ),
        nextCursor: z.optional(z.string()),
    }),
};

export const identityHandlerInputOutputSchema = {
    list: listHandlerSchema,
};
