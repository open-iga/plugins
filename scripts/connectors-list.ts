// Writes connectors.json in the repository root with the version and release tag of each connector.
// Run: bun scripts/connectors-list.ts
import { Glob } from 'bun';
import { basename, dirname } from 'node:path';
import * as z from 'zod/mini';

type ConnectorType = 'sink' | 'source';

type ConnectorEntry = {
    name: string;
    type: ConnectorType;
    version: string;
    tag: string;
};

const packageManifestSchema = z.object({
    name: z.string().check(z.minLength(1)),
    version: z.string().check(z.minLength(1)),
});

const toConnectorType = (parentFolder: string): ConnectorType => {
    if (parentFolder === 'sink-connectors') {
        return 'sink';
    }

    return 'source';
};

const buildConnectorEntries = async (): Promise<ConnectorEntry[]> => {
    const entries: ConnectorEntry[] = [];

    for await (const manifestPath of new Glob('{sink,source}-connectors/*/package.json').scan()) {
        const rawManifest: unknown = await Bun.file(manifestPath).json();
        const manifest = packageManifestSchema.parse(rawManifest);
        const connectorDir = dirname(manifestPath);
        const name = basename(connectorDir);
        const type = toConnectorType(basename(dirname(connectorDir)));

        entries.push({
            name,
            type,
            version: manifest.version,
            tag: `${manifest.name}@${manifest.version}`,
        });
    }

    entries.sort((left, right) => left.name.localeCompare(right.name));

    return entries;
};

const connectors = await buildConnectorEntries();
await Bun.write('connectors.json', `${JSON.stringify(connectors, null, 4)}\n`);
