import * as z from 'zod/mini';

// Only the fields this connector reads. Anything else in a response is ignored.
// The reference marks no field as required, so each required field here is our own choice.
const requiredText = z.string().check(z.minLength(1));
const optionalText = z.nullish(z.string());

// https://developer.personio.de/reference/post_v2-auth-token
export const tokenSchema = z.object({ access_token: requiredText });

// An item of `_data`: https://developer.personio.de/reference/get_v2-persons
const personSchema = z.object({
    id: requiredText,
    // An address that is not valid is left out, so that one record does not stop the sync.
    email: z.catch(z.nullish(z.email()), null),
    first_name: optionalText,
    last_name: optionalText,
    preferred_name: optionalText,
    status: optionalText,
});

// An item of `_data`: https://developer.personio.de/reference/get_v2-persons-person-id-employments
const employmentSchema = z.object({
    status: optionalText,
    supervisor: z.nullish(z.object({ id: optionalText })),
    position: z.nullish(z.object({ title: optionalText })),
    org_units: z.nullish(z.array(z.object({ type: optionalText, id: optionalText }))),
    employment_start_date: optionalText,
    employment_end_date: optionalText,
});

// The page links are required: without them a broken page looks like the last one.
// `links.next.href` appears only in the response example: https://developer.personio.de/reference/get_v2-persons
export const personPageSchema = z.object({
    _data: z.array(personSchema),
    _meta: z.object({ links: z.object({ next: z.nullish(z.object({ href: requiredText })) }) }),
});

// https://developer.personio.de/reference/get_v2-persons-person-id-employments
export const employmentPageSchema = z.object({ _data: z.array(employmentSchema) });

export type Person = z.infer<typeof personSchema>;
export type Employment = z.infer<typeof employmentSchema>;
export type PersonPage = z.infer<typeof personPageSchema>;
