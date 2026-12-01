import * as z from 'zod/mini';
import { tokenSchema } from './schema.ts';

export const PERSONIO_API = 'https://api.personio.de';

export type SafeFetchResult<Data> = { ok: true; data: Data } | { ok: false; error: string };

type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

const toSuccess = <Data>(data: Data) => ({ ok: true as const, data });

const toFailure = (error: string) => ({ ok: false as const, error });

const getBody = async (url: string, init: FetchInit): Promise<SafeFetchResult<string>> => {
    try {
        const response = await fetch(url, init);

        if (!response) {
            return toFailure('no response');
        }

        if (!response.ok) {
            return toFailure(`status ${response.status}`);
        }

        const body = await response.text();

        return body ? toSuccess(body) : toFailure('empty response');
    } catch (error) {
        return toFailure(`request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
};

const parseBody = <Schema extends z.ZodMiniType>(body: string, schema: Schema): SafeFetchResult<z.infer<Schema>> => {
    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        return toFailure('response is not JSON');
    }

    const result = z.safeParse(schema, json);

    return result.success ? toSuccess(result.data) : toFailure(`unexpected response: ${z.prettifyError(result.error)}`);
};

// Returns the validated response or an error, and does not throw. Errors never include the body: it can hold personal data.
export const safeFetch = async <Schema extends z.ZodMiniType>(
    url: string,
    { schema, ...init }: FetchInit & { schema: Schema },
): Promise<SafeFetchResult<z.infer<Schema>>> => {
    const body = await getBody(url, init);

    return body.ok ? parseBody(body.data, schema) : body;
};

export const buildAuthHeaders = (token: string) => ({ authorization: `Bearer ${token}`, accept: 'application/json' });

export const getAccessToken = async (clientId: string, clientSecret: string) => {
    const form = { grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret };

    // https://developer.personio.de/reference/post_v2-auth-token
    const result = await safeFetch(`${PERSONIO_API}/v2/auth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: Object.entries(form)
            .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
            .join('&'),
        schema: tokenSchema,
    });

    if (!result.ok) {
        throw new Error(`Personio authentication failed: ${result.error}`);
    }

    return result.data.access_token;
};
