import { setupTestContainer } from '@open-iga/connector-sdk/test';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';

let ministack: StartedTestContainer | undefined;
let pendingMiniStack: Promise<string> | undefined;

const startMiniStack = async () => {
    const startTime = performance.now();
    console.log('Setting up MiniStack using testcontainers');
    ministack = await new GenericContainer('ministackorg/ministack:1.5').withExposedPorts(4566).start();

    console.log(`MiniStack through testcontainers started in ${Math.ceil((performance.now() - startTime) / 1_000)}s`);
    const endpoint = `http://localhost:${ministack.getMappedPort(4566)}`;
    process.env.AWS_ENDPOINT_URL = endpoint;

    return endpoint;
};

const stopMiniStack = async () => {
    const active = ministack;
    ministack = undefined;
    pendingMiniStack = undefined;
    await active?.stop();
};

// Runs the connector tests on open-iga in one container; the hosts that the connector calls in us-east-1 go to MiniStack.
setupTestContainer({
    coreVersion: '0.1.0',
    hosts: ['iam.amazonaws.com', 'sts.us-east-1.amazonaws.com'],
    onCleanup: stopMiniStack,
});

// Starts MiniStack on the first e2e test so pure unit tests run without Docker.
export const ensureMiniStack = () => {
    if (!pendingMiniStack) {
        pendingMiniStack = startMiniStack().catch((error: unknown) => {
            pendingMiniStack = undefined;
            throw error;
        });
    }

    return pendingMiniStack;
};
