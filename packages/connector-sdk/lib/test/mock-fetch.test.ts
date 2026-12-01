import { describe, it, expect } from 'bun:test';
import { createFetchProxy } from './mock-fetch.ts';

describe('createFetchProxy', () => {
    it('should deny paths that do not match a path parameter endpoint', () => {
        const proxy = createFetchProxy('http://localhost:1', {});
        proxy.setAllowedEndpoint([
            { method: 'GET', url: 'https://domain.com/persons/{personId}/employments', description: 'endpoint' },
        ]);

        for (const path of ['persons//employments', 'persons/1/2/employments', 'persons/1/salaries', 'persons/1']) {
            expect(() => proxy.fetch(`https://domain.com/${path}`)).toThrow(/Denying the request/);
        }
    });
});
