# @open-iga/connector-sdk

Write [OpenIGA](https://openiga.dev/) connectors in TypeScript and compile them to Extism WASM modules that the OpenIGA core runs.

> **Bun only.** The package ships TypeScript source, and the `open-iga-sdk` CLI runs on Bun. It does not work with
> Node.js, npm scripts that run Node, or other runtimes.

## Requirements

- [Bun](https://bun.sh) 1.5.0 or later.
- The [`extism-js`](https://github.com/extism/js-pdk) CLI 1.5.1 on your `PATH`. Newer versions make WASM that the OpenIGA
  core cannot load (see `KNOWN_ISSUES.md` in the repository root).

## Install

```sh
bun add -d @open-iga/connector-sdk
```

## Use

1. Write the connector with `OpenIgaConnector` and default-export it. See
   [the AWS connector](https://github.com/open-iga/plugins/tree/main/sink-connectors/aws) for an example.
2. Extend `@open-iga/connector-sdk/tsconfig.connector.json` in your `tsconfig.json`. It gives you the types of the
   connector runtime.
3. Compile:

    ```sh
    bunx open-iga-sdk compile --entryPoint src/my-connector.ts
    ```

    The module is written to `.open-iga/<connector name>.wasm`.

## Test

The tests run the compiled module with `open-iga connector test` in a container. This is the same runtime as the
open-iga core: scoped config, egress only over https to the declared endpoints on public addresses, and the memory and
time limits. No database is needed, and nothing changes on your machine. It needs Docker, or another container runtime
that [testcontainers](https://testcontainers.com) supports.

1. Add a test preload that sets up the container. It starts on the first `createTestHost` call and is removed after the
   tests, so pure unit tests do not start a container.

    ```ts
    // test-setup.ts
    import { setupTestContainer } from '@open-iga/connector-sdk/test';

    setupTestContainer({ coreVersion: '0.1.0', hosts: ['api.example.com'] });
    ```

    ```toml
    # bunfig.toml
    [test]
    preload = ['./test-setup.ts']
    ```

2. In the tests, create a test host and call the operations:

    ```ts
    import { createTestHost } from '@open-iga/connector-sdk/test';
    import myConnector from '../src/my-connector.ts';

    const host = await createTestHost({
        plugin: myConnector,
        config: { MY_API_TOKEN: 'test' },
        // Requests to api.example.com go to a local stand-in of the API, for example a Bun.serve server.
        upstreams: { 'api.example.com': 'http://localhost:4566' },
    });

    const result = await host.callIdentities('person', 'list', { tenant: { id: 'acme' } });
    const emailResult = await host.callAccountActions('user', 'create', input, { emailRecipient: input.email });
    console.log(host.sentEmails); // the emails, as open-iga renders them
    ```

- **coreVersion:** the open-iga release that runs the connector. The SDK downloads its Linux binary once, checks its
  sha256 against the release checksums and keeps it in `~/.cache/open-iga`. Set `OPEN_IGA_BIN` to use another Linux
  build, for example a local one.
- **hosts:** every hostname that the connector calls in the tests. In the container they point at a proxy with a
  certificate that open-iga trusts. The proxy sends each request to the upstream that the test host gives.
- **Upstreams:** a `localhost` upstream is the stand-in on your machine. It must listen on all addresses, as
  `Bun.serve` does by default. A later test host can change the upstream of a host.
- **Config:** give every required config of the connector, also of the operations that the test does not call.
  open-iga checks all of them, as for an onboarded system.
- **Emails:** open-iga sends an email only to the identity of the operation. Give it with `emailRecipient`.
- **Ryuk:** `setupTestContainer` turns off Ryuk, the cleanup container of testcontainers, because it does not start on
  some runtimes, for example rootless Podman. Set `TESTCONTAINERS_RYUK_DISABLED=false` to keep it.
- **Timeout:** the first run pulls the `oven/bun` image. Pass `--timeout 120000` (or higher) to `bun test`.

> [!WARNING]
> **Not concurrent-safe within one test process.** All `createTestHost` calls in a test run share one container and one
> upstream map. Do not run tests with `bun test --concurrent` or parallel calls that map the same host to different
> upstreams. Connector test suites are small and finish in seconds sequentially (the default in `bun test`), so
> intra-process concurrency is out of scope for now and will be added later if needed.

## Known issues

Read `KNOWN_ISSUES.md` in the [repository root](https://github.com/open-iga/plugins/blob/main/KNOWN_ISSUES.md).
