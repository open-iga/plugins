import { networkInterfaces } from 'node:os';

// Runs inside the test container. It points the hosts that the connector calls at this container, ends TLS for them
// and sends each request to the upstream that the test host of the request set.
const hosts = (JSON.parse(Bun.env.OPEN_IGA_TEST_HOSTS ?? '[]') as string[]).map((host) => host.toLowerCase());
const UPSTREAMS_FILE = '/open-iga/upstreams.json';

// The address of this container on the test network, which is in 198.18.0.0/15
const getContainerAddress = () => {
    const addresses = Object.values(networkInterfaces()).flatMap((entries) => entries ?? []);
    const address = addresses.find(
        (entry) =>
            entry.family === 'IPv4' && (entry.address.startsWith('198.18.') || entry.address.startsWith('198.19.')),
    );
    if (!address) {
        throw new Error('The test container has no address in 198.18.0.0/15');
    }

    return address.address;
};

// Some container runtimes copy the hosts file of the machine, so other lines for these hosts are removed.
const writeHostsFile = async (address: string) => {
    const isOtherLine = (line: string) => !line.split(/\s+/).some((name) => hosts.includes(name.toLowerCase()));
    const kept = (await Bun.file('/etc/hosts').text()).split('\n').filter((line) => line && isOtherLine(line));
    const added = hosts.map((host) => `${address} ${host}`);

    await Bun.write('/etc/hosts', [...kept, ...added].join('\n') + '\n');
};

// Read per request: createTestHost updates this file atomically when a test changes its upstreams.
const getUpstream = async (host: string) => {
    const upstreamsFile = Bun.file(UPSTREAMS_FILE);
    const upstreamByHost = (await upstreamsFile.exists())
        ? ((await upstreamsFile.json()) as Record<string, string>)
        : {};

    return upstreamByHost[host.toLowerCase()];
};

// Builds the upstream URL from the configured origin so paths starting with `//` cannot override the host.
const buildTargetUrl = (upstream: string, incoming: URL) => {
    const targetUrl = new URL(upstream);
    targetUrl.pathname = incoming.pathname;
    targetUrl.search = incoming.search;

    return targetUrl;
};

// As PID 1 in Linux containers, default SIGTERM is ignored unless handled explicitly; exit immediately on stop.
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));

await writeHostsFile(getContainerAddress());

Bun.serve({
    port: 443,
    tls: { cert: Bun.file('/open-iga/cert.pem'), key: Bun.file('/open-iga/key.pem') },
    fetch: async (request) => {
        const url = new URL(request.url);
        const upstream = await getUpstream(url.hostname);
        if (!upstream) {
            return new Response(`No upstream for ${url.hostname}: set it in the upstreams of createTestHost`, {
                status: 502,
            });
        }

        const targetUrl = buildTargetUrl(upstream, url);
        try {
            return await fetch(targetUrl, {
                method: request.method,
                headers: request.headers,
                body: request.body,
                redirect: 'manual',
            });
        } catch (error) {
            return new Response(`Test proxy failed to reach ${targetUrl.origin}: ${String(error)}`, { status: 502 });
        }
    },
});

console.log('open-iga test proxy ready');
