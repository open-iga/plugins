import { describe, it, expect } from 'bun:test';
import { validateConfigPlaceHolder, validateAndGenerateConnectorManifest } from './manifest.ts';
import { OpenIgaConnector } from '../../iga/connector/builder.ts';
import type { ConnectorConfig } from '../../iga/connector/validation-schema/connector.config.schema.ts';
import type { ConnectorOperation } from '../../iga/connector/validation-schema/connector.operation.schema.ts';

const config = (entries: { name: string; required: boolean }[]): ConnectorConfig =>
    entries.map(({ name, required }) => ({ name, description: name, required }));

const endpoints = (urls: string[]): ConnectorOperation['endpoints'] =>
    urls.map((url) => ({ method: 'GET', url, description: 'endpoint' }));

describe('validateConfigPlaceHolder', () => {
    it('should throw error if the config in placeholder is missing the config', () => {
        expect(() =>
            validateConfigPlaceHolder({
                endpoints: endpoints(['https://site.{{ REGION }}.domain.com']),
                config: config([]),
            }),
        ).toThrow(/REGION.*is missing in the config/);
    });

    it('should throw error if the config in placeholder is defined but not required', () => {
        expect(() =>
            validateConfigPlaceHolder({
                endpoints: endpoints(['https://site.{{ REGION }}.domain.com']),
                config: config([{ name: 'REGION', required: false }]),
            }),
        ).toThrow(/must be marked as required/);
    });

    it('should not throw an error if the config in placeholder is available in the config', () => {
        expect(() =>
            validateConfigPlaceHolder({
                endpoints: endpoints(['https://site.{{ REGION }}.domain.com']),
                config: config([{ name: 'REGION', required: true }]),
            }),
        ).not.toThrow();
    });

    it('should not throw an error when the url has no placeholders', () => {
        expect(() =>
            validateConfigPlaceHolder({
                endpoints: endpoints(['https://site.domain.com']),
                config: config([]),
            }),
        ).not.toThrow();
    });
});

describe('validateAndGenerateConnectorManifest', () => {
    it('should throw error when the default export is not a connector instance', () => {
        expect(() => validateAndGenerateConnectorManifest({})).toThrow(/should be an instance of OpenIgaConnector/);
    });

    it('should throw error when a required config has a default', () => {
        const connector = new OpenIgaConnector({
            type: 'sink',
            name: 'connector',
            description: 'desc',
            config: [{ name: 'REGION', description: 'region', required: true, default: 'us-east-1' }],
            allowedDomains: ['domain.com'],
        });

        expect(() => validateAndGenerateConnectorManifest(connector)).toThrow(
            /A required config cannot have a default/,
        );
    });

    it('should throw error when connector settings is invalid', () => {
        const connector = new OpenIgaConnector({
            type: 'sink',
            // Invalid: name must be a non-empty string
            name: '',
            description: 'desc',
            config: [],
            allowedDomains: ['domain.com'],
        });

        expect(() => validateAndGenerateConnectorManifest(connector)).toThrow(
            /Validation Failed for connector setting/,
        );
    });

    it('should throw error when connector action details are invalid', () => {
        const connector = new OpenIgaConnector({
            type: 'sink',
            name: 'connector',
            description: 'desc',
            config: [{ name: 'REGION', description: 'region', required: true }],
            allowedDomains: ['domain.com'],
        }).registerAccountActions('iam-user', {
            type: 'create',
            description: 'create user',
            // Invalid: url must start with http:// or https://
            endpoints: [{ method: 'POST', url: 'ftp://domain.com', description: 'endpoint' }],
            handler: () => ({}) as never,
        });

        expect(() => validateAndGenerateConnectorManifest(connector)).toThrow(
            /Validation failed for action type create in the managed resource iam-user/,
        );
    });

    it('should enforce the operations allowed for each connector type', () => {
        const settings = { name: 'connector', description: 'desc', config: [], allowedDomains: ['domain.com'] };
        const operation = {
            type: 'list' as const,
            description: 'list',
            endpoints: endpoints(['https://domain.com']),
            handler: () => ({}) as never,
        };
        const source = new OpenIgaConnector({ ...settings, type: 'source' });
        const sink = new OpenIgaConnector({ ...settings, type: 'sink' });

        // @ts-expect-error a source connector cannot register account actions
        source.registerAccountActions('employee', operation);
        // @ts-expect-error a sink connector cannot register identities
        sink.registerIdentities('employee', operation);

        expect(() => validateAndGenerateConnectorManifest(source)).toThrow(/source connector cannot register/);
        expect(() => validateAndGenerateConnectorManifest(sink)).toThrow(/sink connector cannot register/);
    });

    it('should list the identities of a source connector in the manifest', () => {
        const connector = new OpenIgaConnector({
            type: 'source',
            name: 'connector',
            description: 'desc',
            config: [],
            allowedDomains: ['domain.com'],
        }).registerIdentities('employee', {
            type: 'list',
            description: 'list employees',
            endpoints: endpoints(['https://domain.com']),
            handler: () => ({ identities: [] }),
        });

        const manifest = validateAndGenerateConnectorManifest(connector);

        expect(manifest.type).toBe('source');
        expect(Object.keys(manifest.identities)).toEqual(['employee']);
    });

    it('should generate a manifest for a valid connector', () => {
        const connector = new OpenIgaConnector({
            type: 'sink',
            name: 'connector',
            description: 'desc',
            config: [{ name: 'REGION', description: 'region', required: true }],
            allowedDomains: ['domain.com'],
        }).registerAccountActions('iam-user', {
            type: 'create',
            description: 'create user',
            endpoints: [{ method: 'POST', url: 'https://site.{{ REGION }}.domain.com', description: 'endpoint' }],
            handler: () => ({}) as never,
        });

        const manifest = validateAndGenerateConnectorManifest(connector);

        expect(manifest.name).toBe('connector');
        expect(manifest.description).toBe('desc');
        expect(manifest.allowedDomains).toEqual(['domain.com']);
        expect(Object.keys(manifest.actions)).toEqual(['iam-user']);
        expect(manifest.actions['iam-user']!.create).toMatchObject({
            description: 'create user',
        });
    });
});
