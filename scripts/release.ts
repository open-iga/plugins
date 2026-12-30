// Creates a GitHub release for every connector version that doesn't have one yet. Compile first.
// Each release also has connectors.json: all released connectors with their WASM URL and sha256.
// Preview without creating anything: bun scripts/release.ts --dry-run
import { $, Glob } from 'bun';
import { basename, dirname, join } from 'node:path';
import * as z from 'zod/mini';

type ConnectorEntry = {
    name: string;
    type: 'sink' | 'source';
    version: string;
    url: string;
    sha256: string;
};

type Connector = {
    directory: string;
    tag: string;
    version: string;
};

const isDryRun = process.argv.includes('--dry-run');
const connectorListPath = join('.open-iga', 'connectors.json');

const packageManifestSchema = z.object({
    name: z.string().check(z.minLength(1)),
    version: z.string().check(z.minLength(1)),
});

const releaseSchema = z.object({ assets: z.array(z.object({ name: z.string(), digest: z.string() })) });
const sha256Schema = z.string().check(z.regex(/^[0-9a-f]{64}$/));

const readConnector = async (manifestPath: string): Promise<Connector> => {
    const { name, version } = packageManifestSchema.parse(await Bun.file(manifestPath).json());

    return { directory: dirname(manifestPath), tag: `${name}@${version}`, version };
};

const getOnlyWasm = (fileNames: string[], tag: string): string => {
    const [wasmName, ...others] = fileNames.filter((fileName) => fileName.endsWith('.wasm'));

    if (!wasmName || others.length > 0) {
        throw new Error(`Expected one .wasm file for ${tag}, found ${wasmName ? others.length + 1 : 0}`);
    }

    return wasmName;
};

const toConnectorEntry = (connector: Connector, wasmName: string, sha256: string): ConnectorEntry => {
    const tagPath = connector.tag.split('/').map(encodeURIComponent).join('/');

    return {
        name: basename(connector.directory),
        type: connector.directory.startsWith('sink-connectors') ? 'sink' : 'source',
        version: connector.version,
        url: `https://github.com/open-iga/plugins/releases/download/${tagPath}/${wasmName}`,
        sha256: sha256Schema.parse(sha256),
    };
};

// The hash comes from the release, because a new build of the same version can have another hash
const getReleasedEntry = async (connector: Connector): Promise<ConnectorEntry | undefined> => {
    const release = await $`gh release view ${connector.tag} --json assets`.nothrow().quiet();

    if (release.exitCode !== 0) {
        return undefined;
    }

    const { assets } = releaseSchema.parse(release.json());
    const wasmName = getOnlyWasm(
        assets.map((asset) => asset.name),
        connector.tag,
    );
    const digest = assets.find((asset) => asset.name === wasmName)?.digest ?? '';

    return toConnectorEntry(connector, wasmName, digest.replace('sha256:', ''));
};

const releaseConnector = async (connector: Connector, releasedEntries: ConnectorEntry[]): Promise<ConnectorEntry> => {
    const outputDir = join(connector.directory, '.open-iga');
    const wasmName = getOnlyWasm([...new Glob('*.wasm').scanSync(outputDir)], connector.tag);
    const wasmPath = join(outputDir, wasmName);
    const hash = new Bun.CryptoHasher('sha256').update(await Bun.file(wasmPath).bytes()).digest('hex');
    await Bun.write(`${wasmPath}.hash.txt`, `${hash}\n`);

    const entry = toConnectorEntry(connector, wasmName, hash);
    const entries = [...releasedEntries, entry].sort((left, right) => left.name.localeCompare(right.name));
    await Bun.write(connectorListPath, `${JSON.stringify(entries, null, 4)}\n`);

    const assets = [wasmPath, `${wasmPath}.hash.txt`, connectorListPath];

    if (isDryRun) {
        console.log(`Would release ${connector.tag} with ${assets.join(', ')}`);
        console.log(await Bun.file(connectorListPath).text());

        return entry;
    }

    // releases/latest/download/connectors.json always gives the list of the newest release
    await $`gh release create ${connector.tag} --title ${connector.tag} --generate-notes --latest ${assets}`;

    return entry;
};

const releasedEntries: ConnectorEntry[] = [];
const unreleasedConnectors: Connector[] = [];

for await (const manifestPath of new Glob('{sink,source}-connectors/*/package.json').scan()) {
    const connector = await readConnector(manifestPath);
    const releasedEntry = await getReleasedEntry(connector);

    if (releasedEntry) {
        console.log(`Skipping ${connector.tag}: already released`);
        releasedEntries.push(releasedEntry);
        continue;
    }

    unreleasedConnectors.push(connector);
}

for (const connector of unreleasedConnectors) {
    releasedEntries.push(await releaseConnector(connector, releasedEntries));
}
