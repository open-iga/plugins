// Prints the changed packages and everything that depends on them, as the CI job matrix.
// Run locally: TURBO_SCM_BASE=origin/main bun scripts/affected-packages.ts
import { $ } from 'bun';
import { appendFile } from 'node:fs/promises';

const { packages } = await $`bunx turbo ls --affected --output=json`.json();
const matrix = packages.items.map(({ name, path }: { name: string; path: string }) => ({ name, path }));
const output = `packages=${JSON.stringify(matrix)}`;

console.log(output);

if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `${output}\n`);
}
