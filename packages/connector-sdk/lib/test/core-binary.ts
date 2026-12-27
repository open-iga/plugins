import { chmod, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const RELEASES_URL = 'https://github.com/open-iga/open-iga/releases/download';

const CACHE_DIR = join(homedir(), '.cache', 'open-iga');

// A release version without the `v`, for example 0.1.0 or 0.1.0-alpha.x
const VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/;

const ARCHITECTURES: Record<string, string> = { x64: 'amd64', arm64: 'arm64' };

const pendingBinaryByVersion = new Map<string, Promise<string>>();

// The binary runs in a Linux container with the CPU architecture of this machine, also on macOS.
const getAssetName = () => {
    const architecture = ARCHITECTURES[process.arch];
    if (!architecture) {
        throw new Error(`open-iga has no Linux release for ${process.arch}. Set OPEN_IGA_BIN to a local Linux build`);
    }

    return `open-iga-linux-${architecture}`;
};

const fetchAsset = async (version: string, name: string) => {
    const response = await fetch(`${RELEASES_URL}/v${version}/${name}`);
    if (!response.ok) {
        throw new Error(`Download of ${name} from open-iga v${version} failed with status ${response.status}`);
    }

    return response;
};

// Downloads the release binary and keeps it only when its sha256 matches checksums.txt of the release.
// Writes to a temp file and renames atomically so parallel test processes never see a partial binary.
const downloadBinary = async (version: string, binaryPath: string) => {
    const assetName = getAssetName();
    const checksums = await (await fetchAsset(version, 'checksums.txt')).text();
    const expectedHash = checksums
        .split('\n')
        .find((line) => line.endsWith(`  ${assetName}`))
        ?.split(' ')[0];
    const binary = await (await fetchAsset(version, assetName)).bytes();
    const hash = new Bun.CryptoHasher('sha256').update(binary).digest('hex');

    if (!expectedHash || hash !== expectedHash) {
        throw new Error(`The sha256 of ${assetName} does not match checksums.txt of open-iga v${version}`);
    }

    await mkdir(dirname(binaryPath), { recursive: true });
    const tempPath = `${binaryPath}.${crypto.randomUUID()}.tmp`;
    try {
        await Bun.write(tempPath, binary);
        await chmod(tempPath, 0o755);
        await rename(tempPath, binaryPath);
    } catch (error) {
        await rm(tempPath, { force: true });
        throw error;
    }
};

/**
 * Returns the path of the Linux open-iga binary: OPEN_IGA_BIN when it is set, else the release of the given version,
 * which is downloaded once into the cache.
 */
export const getCoreBinary = async (version: string) => {
    const override = process.env.OPEN_IGA_BIN;
    if (override) {
        if (!(await Bun.file(override).exists())) {
            throw new Error(`OPEN_IGA_BIN does not exist: ${override}`);
        }

        return override;
    }

    if (!VERSION_PATTERN.test(version)) {
        throw new Error(`"${version}" is not an open-iga release version, for example 0.1.0`);
    }

    let pendingBinary = pendingBinaryByVersion.get(version);
    if (!pendingBinary) {
        pendingBinary = (async () => {
            const binaryPath = join(CACHE_DIR, 'bin', version, getAssetName());
            if (!(await Bun.file(binaryPath).exists())) {
                await downloadBinary(version, binaryPath);
            }

            return binaryPath;
        })().catch((error: unknown) => {
            pendingBinaryByVersion.delete(version);
            throw error;
        });
        pendingBinaryByVersion.set(version, pendingBinary);
    }

    return pendingBinary;
};
