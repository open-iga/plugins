// Creates a GitHub release for every connector version that doesn't have one yet. Compile first.
// Preview without creating anything: bun scripts/release.ts --dry-run
import { $, Glob } from 'bun';
import { dirname, join } from 'node:path';

const isDryRun = process.argv.includes('--dry-run');

for await (const manifestPath of new Glob('{sink,source}-connectors/*/package.json').scan()) {
    const { name, version } = await Bun.file(manifestPath).json();
    const tag = `${name}@${version}`;

    // 0.0.0 means no changeset has versioned this connector yet
    if (version === '0.0.0') {
        console.log(`Skipping ${tag}: not versioned yet`);
        continue;
    }

    if ((await $`gh release view ${tag}`.nothrow().quiet()).exitCode === 0) {
        console.log(`Skipping ${tag}: already released`);
        continue;
    }

    const outputDir = join(dirname(manifestPath), '.open-iga');
    const wasmPaths = [...new Glob('*.wasm').scanSync(outputDir)].map((file) => join(outputDir, file));

    if (wasmPaths.length === 0) {
        throw new Error(`No .wasm file in ${outputDir} for ${tag}`);
    }

    const assets: string[] = [];

    for (const wasmPath of wasmPaths) {
        const hash = new Bun.CryptoHasher('sha256').update(await Bun.file(wasmPath).bytes()).digest('hex');
        await Bun.write(`${wasmPath}.hash.txt`, `${hash}\n`);
        assets.push(wasmPath, `${wasmPath}.hash.txt`);
    }

    if (isDryRun) {
        console.log(`Would release ${tag} with ${assets.join(', ')}`);
        continue;
    }

    await $`gh release create ${tag} --title ${tag} --generate-notes ${assets}`;
}
