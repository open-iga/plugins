// Creates a GitHub release for every connector version that doesn't have one yet. Compile first.
// Then adds connectors.json, the list of all released connectors, to the newest release and marks it as latest.
// Preview without changing anything: bun scripts/release.ts --dry-run
import { $, Glob } from 'bun';
import { basename, dirname, join } from 'node:path';
import * as z from 'zod/mini';

type Connector = {
    directory: string;
    version: string;
    tag: string;
};

type ConnectorEntry = {
    name: string;
    type: 'sink' | 'source';
    version: string;
    url: string;
    sha256: string;
};

const isDryRun = process.argv.includes('--dry-run');
const connectorListName = 'connectors.json';

const packageManifestSchema = z.object({
    name: z.string().check(z.minLength(1)),
    version: z.string().check(z.minLength(1)),
});

const releaseSchema = z.object({
    tagName: z.string(),
    isDraft: z.boolean(),
    assets: z.array(z.object({ name: z.string(), url: z.string(), digest: z.nullable(z.string()) })),
});

const readConnectors = async (): Promise<Connector[]> => {
    const connectors: Connector[] = [];

    for await (const manifestPath of new Glob('{sink,source}-connectors/*/package.json').scan()) {
        const { name, version } = packageManifestSchema.parse(await Bun.file(manifestPath).json());
        connectors.push({ directory: dirname(manifestPath), version, tag: `${name}@${version}` });
    }

    return connectors.sort((left, right) => basename(left.directory).localeCompare(basename(right.directory)));
};

const calculateSha256 = (data: Uint8Array | string) => new Bun.CryptoHasher('sha256').update(data).digest('hex');

const isReleased = async (tag: string) => (await $`gh release view ${tag}`.nothrow().quiet()).exitCode === 0;

const createRelease = async ({ directory, tag }: Connector) => {
    const outputDir = join(directory, '.open-iga');
    const wasmPaths = [...new Glob('*.wasm').scanSync(outputDir)].map((file) => join(outputDir, file));

    if (wasmPaths.length === 0) {
        throw new Error(`No .wasm file in ${outputDir} for ${tag}`);
    }

    const assets: string[] = [];

    for (const wasmPath of wasmPaths) {
        await Bun.write(`${wasmPath}.hash.txt`, `${calculateSha256(await Bun.file(wasmPath).bytes())}\n`);
        assets.push(wasmPath, `${wasmPath}.hash.txt`);
    }

    if (isDryRun) {
        console.log(`Would release ${tag} with ${assets.join(', ')}`);

        return;
    }

    // Not the latest yet: publishConnectorList marks it after it has the list
    await $`gh release create ${tag} --title ${tag} --generate-notes --latest=false ${assets}`;
};

const buildConnectorEntry = async ({ directory, version, tag }: Connector): Promise<ConnectorEntry> => {
    const { isDraft, assets } = releaseSchema.parse(
        await $`gh release view ${tag} --json tagName,isDraft,assets`.json(),
    );

    if (isDraft) {
        throw new Error(`The release ${tag} is still a draft: publish or delete it, then run again`);
    }

    const wasmAsset = assets.find((asset) => asset.name.endsWith('.wasm'));

    if (!wasmAsset?.digest) {
        throw new Error(`The release ${tag} has no .wasm file with a sha256`);
    }

    return {
        name: basename(directory),
        type: directory.startsWith('sink-connectors') ? 'sink' : 'source',
        version,
        url: wasmAsset.url,
        sha256: wasmAsset.digest.replace('sha256:', ''),
    };
};

// Without a new release, the list goes to the current latest release. This repairs a run that failed before.
const publishConnectorList = async (connectors: Connector[], newestTag: string | undefined) => {
    const entries = await Promise.all(connectors.map(buildConnectorEntry));
    const connectorList = `${JSON.stringify(entries, null, 4)}\n`;

    const viewArguments = newestTag ? [newestTag] : [];
    const release = releaseSchema.parse(await $`gh release view ${viewArguments} --json tagName,isDraft,assets`.json());
    const publishedList = release.assets.find((asset) => asset.name === connectorListName);

    if (publishedList?.digest === `sha256:${calculateSha256(connectorList)}`) {
        console.log(`Skipping ${connectorListName}: ${release.tagName} already has it`);

        return;
    }

    if (isDryRun) {
        console.log(`Would add ${connectorListName} to ${release.tagName}:\n${connectorList}`);

        return;
    }

    const connectorListPath = join('.open-iga', connectorListName);
    await Bun.write(connectorListPath, connectorList);
    await $`gh release upload ${release.tagName} ${connectorListPath} --clobber`;
    await $`gh release edit ${release.tagName} --latest`;
};

const connectors = await readConnectors();
let newestTag: string | undefined;

for (const connector of connectors) {
    if (await isReleased(connector.tag)) {
        console.log(`Skipping ${connector.tag}: already released`);
        continue;
    }

    await createRelease(connector);
    newestTag = connector.tag;
}

if (isDryRun && newestTag) {
    console.log(`Would add ${connectorListName} to ${newestTag} and mark it as latest`);
} else {
    await publishConnectorList(connectors, newestTag);
}
