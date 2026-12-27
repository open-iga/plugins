import { afterAll } from 'bun:test';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { GenericContainer, getContainerRuntimeClient, Wait, type StartedTestContainer } from 'testcontainers';
import { getCoreBinary } from './core-binary.ts';

// Maps a hostname that the connector calls to the URL of its local stand-in, for example http://localhost:4566.
export type Upstreams = Record<string, string>;

export type TestContainerSetup = {
    // The open-iga release that runs the connector, for example 0.1.0. OPEN_IGA_BIN overrides it.
    coreVersion: string;
    // Every hostname that the connector calls in the tests, for example api.example.com
    hosts: string[];
    // Optional teardown for connector-owned stand-ins (e.g. an emulator container), run on afterAll and SIGINT/SIGTERM.
    onCleanup?: () => Promise<void>;
};

export type CliResult = { stdout: string; stderr: string; exitCode: number };

type TestContainer = {
    hosts: string[];
    container: StartedTestContainer;
    upstreamByHost: Upstreams;
    copiedWasmByTarget: Map<string, string>;
    warmedWasmByTarget: Map<string, string>;
    lastUpstreamsJson: string;
    removeNetwork: () => Promise<void>;
};

const DIR = '/open-iga';
const CERT_FILE = `${DIR}/cert.pem`;
const CORE_BINARY = `${DIR}/core-binary`;
const UPSTREAMS_FILE = `${DIR}/upstreams.json`;
const PROXY_IMAGE = 'docker.io/oven/bun:1.5.0';

// The name of this machine inside the container; a stand-in on localhost is reachable under it.
const HOST_MACHINE = 'open-iga-test-host';

const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

// Valid DNS hostname (no spaces, commas, or shell/OpenSSL metacharacters).
const HOSTNAME_PATTERN =
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

let configuredSetup: TestContainerSetup | undefined;
let testContainer: TestContainer | undefined;
let pendingContainer: Promise<TestContainer> | undefined;
let signalCleanupRegistered = false;

const normalizeHosts = (hosts: string[]) => hosts.map((host) => host.toLowerCase());

const validateHosts = (hosts: string[]) => {
    const invalidHosts = hosts.filter((host) => !HOSTNAME_PATTERN.test(host));
    if (invalidHosts.length > 0) {
        throw new Error(`Invalid test hostnames in setupTestContainer: ${invalidHosts.join(', ')}`);
    }
};

// open-iga sends requests only to public addresses. 198.18.0.0/15 is not private, so the container gets an address in
// a random /24 of it. A random one lets test runs in parallel each create their own network.
const toRandomSubnet = () => {
    const block = Math.floor(Math.random() * 512);

    return `198.${18 + Math.floor(block / 256)}.${block % 256}.0/24`;
};

const createNetwork = async (name: string) => {
    const client = await getContainerRuntimeClient();
    let lastError: unknown;

    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            const network = await client.network.create({
                Name: name,
                Driver: 'bridge',
                IPAM: { Config: [{ Subnet: toRandomSubnet() }] },
            });

            return () => client.network.remove(network);
        } catch (error) {
            lastError = error;
        }
    }

    throw new Error(`Cannot create the test network: ${String(lastError)}`);
};

// A stand-in on this machine is reachable from the container through the host gateway, not through localhost.
const toContainerUpstream = (upstream: string) => {
    const url = new URL(upstream);
    // A stand-in must listen on all addresses, as Bun.serve does by default
    if (LOCAL_HOSTNAMES.includes(url.hostname)) {
        url.hostname = HOST_MACHINE;
    }

    return url.toString();
};

// The certificate is valid for the connector hosts; open-iga trusts it through SSL_CERT_FILE.
const buildStartCommand = (hosts: string[]) => {
    const subjectAltNames = ['open-iga-test', ...hosts].map((host) => `DNS:${host}`).join(',');

    return [
        'sh',
        '-c',
        `openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=open-iga-test -addext "subjectAltName=$1" ` +
            `-keyout ${DIR}/key.pem -out ${CERT_FILE} 2>/dev/null && exec bun ${DIR}/proxy.ts`,
        'sh',
        subjectAltNames,
    ];
};

const startTestContainer = async ({ coreVersion, hosts }: TestContainerSetup): Promise<TestContainer> => {
    const binaryPath = await getCoreBinary(coreVersion);
    const networkName = `open-iga-test-${crypto.randomUUID()}`;
    const removeNetwork = await createNetwork(networkName);

    try {
        const container = await new GenericContainer(PROXY_IMAGE)
            .withNetworkMode(networkName)
            .withExtraHosts([{ host: HOST_MACHINE, ipAddress: 'host-gateway' }])
            .withCopyFilesToContainer([
                { source: binaryPath, target: CORE_BINARY, mode: 0o755 },
                { source: join(import.meta.dir, 'container-proxy.ts'), target: `${DIR}/proxy.ts` },
            ])
            .withEnvironment({ OPEN_IGA_TEST_HOSTS: JSON.stringify(hosts) })
            .withCommand(buildStartCommand(hosts))
            .withWaitStrategy(Wait.forLogMessage('open-iga test proxy ready'))
            .start();

        return {
            hosts,
            container,
            upstreamByHost: {},
            copiedWasmByTarget: new Map(),
            warmedWasmByTarget: new Map(),
            lastUpstreamsJson: '',
            removeNetwork,
        };
    } catch (error) {
        await removeNetwork();
        throw error;
    }
};

const stopTestContainer = async () => {
    const active = testContainer ?? (await pendingContainer?.catch(() => undefined));
    testContainer = undefined;
    pendingContainer = undefined;
    if (!active) {
        return;
    }

    try {
        await active.container.stop();
    } finally {
        await active.removeNetwork();
    }
};

const stopAll = async () => {
    await Promise.allSettled([stopTestContainer(), configuredSetup?.onCleanup?.()]);
};

// Clean up container, bridge network, and any stand-in on SIGINT/SIGTERM (e.g. Ctrl+C or turbo canceling sibling tasks).
const registerSignalCleanup = () => {
    if (signalCleanupRegistered) {
        return;
    }

    signalCleanupRegistered = true;
    const onSignal = (signal: NodeJS.Signals) => {
        void stopAll().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
    };

    process.once('SIGINT', () => onSignal('SIGINT'));
    process.once('SIGTERM', () => onSignal('SIGTERM'));
};

/**
 * Call it in a test preload. On the first createTestHost call it starts one container with the open-iga CLI and a
 * proxy for `hosts`; after the tests it removes the container. Unit tests that never call createTestHost skip it.
 */
export const setupTestContainer = (setup: TestContainerSetup) => {
    const hosts = normalizeHosts(setup.hosts);
    validateHosts(hosts);
    configuredSetup = { ...setup, hosts };

    // Ryuk, the cleanup container of testcontainers, does not start on some runtimes, for example rootless Podman.
    // The afterAll below removes the container, so Ryuk is off unless TESTCONTAINERS_RYUK_DISABLED is set.
    process.env.TESTCONTAINERS_RYUK_DISABLED ??= 'true';

    registerSignalCleanup();
    afterAll(stopAll, 60_000);
};

const ensureTestContainer = async (): Promise<TestContainer> => {
    if (testContainer) {
        return testContainer;
    }

    if (!configuredSetup) {
        throw new Error(
            'No open-iga test container. Call setupTestContainer({ coreVersion, hosts }) in a test preload ' +
                '(bunfig.toml: [test] preload)',
        );
    }

    if (!pendingContainer) {
        pendingContainer = startTestContainer(configuredSetup)
            .then((started) => {
                testContainer = started;

                return started;
            })
            .catch((error: unknown) => {
                pendingContainer = undefined;
                throw error;
            });
    }

    return pendingContainer;
};

const getFileSignature = async (filePath: string) => {
    const info = await stat(filePath);

    return `${filePath}:${info.size}:${info.mtimeMs}`;
};

const writeUpstreamsAtomically = async (container: StartedTestContainer, content: string) => {
    const tempPath = `${UPSTREAMS_FILE}.${crypto.randomUUID()}.tmp`;
    await container.copyContentToContainer([{ content, target: tempPath }]);
    const moved = await container.exec(['mv', tempPath, UPSTREAMS_FILE]);
    if (moved.exitCode !== 0) {
        throw new Error(`Failed to update test proxy upstreams: ${moved.stderr.trim()}`);
    }
};

// Copies the connector into the container once per file version and updates the proxy upstreams atomically.
export const prepareConnector = async (wasmPath: string, connectorName: string, upstreams: Upstreams) => {
    const active = await ensureTestContainer();
    const normalizedEntries = Object.entries(upstreams).map(
        ([host, upstream]) => [host.toLowerCase(), upstream] as const,
    );
    const unknownHosts = normalizedEntries.map(([host]) => host).filter((host) => !active.hosts.includes(host));
    if (unknownHosts.length > 0) {
        throw new Error(`Add ${unknownHosts.join(', ')} to the hosts of setupTestContainer in the test preload`);
    }

    for (const [host, upstream] of normalizedEntries) {
        active.upstreamByHost[host] = toContainerUpstream(upstream);
    }

    const containerWasmPath = `${DIR}/${connectorName}.wasm`;
    const signature = await getFileSignature(wasmPath);
    if (active.copiedWasmByTarget.get(containerWasmPath) !== signature) {
        await active.container.copyFilesToContainer([{ source: wasmPath, target: containerWasmPath }]);
        active.copiedWasmByTarget.set(containerWasmPath, signature);
    }

    const upstreamsJson = JSON.stringify(active.upstreamByHost);
    if (upstreamsJson !== active.lastUpstreamsJson) {
        await writeUpstreamsAtomically(active.container, upstreamsJson);
        active.lastUpstreamsJson = upstreamsJson;
    }

    return containerWasmPath;
};

// Populates the CLI's manifest and compiled-WASM disk caches once per WASM version inside beforeAll so individual
// tests never pay the cold ~2s compilation cost.
export const warmConnector = async (
    wasmPath: string,
    containerWasmPath: string,
    args: string[],
    env: Record<string, string>,
) => {
    const active = await ensureTestContainer();
    const signature = await getFileSignature(wasmPath);
    if (active.warmedWasmByTarget.get(containerWasmPath) === signature) {
        return;
    }

    const result = await active.container.exec([CORE_BINARY, ...args], {
        env: { ...env, SSL_CERT_FILE: CERT_FILE },
    });
    if (!result.stderr.includes('required config')) {
        active.warmedWasmByTarget.set(containerWasmPath, signature);
    }
};

export const runCli = async (args: string[], env: Record<string, string>): Promise<CliResult> => {
    const active = await ensureTestContainer();
    const result = await active.container.exec([CORE_BINARY, ...args], {
        env: { ...env, SSL_CERT_FILE: CERT_FILE },
    });

    return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode };
};
