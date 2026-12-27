# Known issues

This file lists the workarounds in this repository and why they exist. Remove an entry when its cause is fixed.

## Connector SDK

### The SDK declares the Extism globals itself

- **What:** `packages/connector-sdk/extism-jspdk.d.ts` declares `Host`, `Memory`, `MemoryHandle` and `I64` itself. It
  declares only the members that the SDK uses. The SDK does not depend on `@extism/js-pdk`.
- **Why:** `@extism/js-pdk` 1.1.1 (the latest version) has `"exports": { ".": { "default": null, "types": "./dist/index.d.ts" } }`.
  TypeScript matches `default` first and stops, so `/// <reference types="@extism/js-pdk" />` finds no types. A
  `/// <reference path>` to `node_modules` works in this repository, but the path is wrong in a project that installs
  the SDK. A Bun patch of the package works only in this repository.
- **Cost:** when the SDK starts to use another Extism member, add it to `extism-jspdk.d.ts`. The typecheck names the
  missing member.
- **Fix:** when `@extism/js-pdk` puts `types` before `default` in `exports`, add it as an SDK dependency, use
  `/// <reference types="@extism/js-pdk" />` and delete the own declarations.

### The SDK does not declare `URL`, `TextEncoder`, `TextDecoder` and `console`

- **What:** the connector runtime has these globals, but the SDK has no types for them.
- **Why:** they came from the `@extism/js-pdk` types (see above). In this repository, `@types/bun` declares them.
- **Cost:** a connector outside this repository that uses them needs `@types/bun` or its own declarations.

### The SDK is Bun only

- **What:** the npm package ships TypeScript source. The `open-iga-sdk` CLI starts with `#!/usr/bin/env bun` and uses
  `Bun.build`.
- **Where Bun runs:** only on the developer machine and in CI, to compile the connector and to run its tests. Bun is
  never a runtime of the connector. The compiled connector is a WASM module, and the OpenIGA core runs it in the Extism
  sandbox.
- **Why:** Bun is one tool for install, bundle, test and run of TypeScript. One tool instead of a package manager, a
  bundler, a TypeScript compiler and a test runner means:
    - fewer tools and dependencies to maintain,
    - fewer security updates and vulnerabilities to track,
    - no build step for the SDK package itself.
- **Cost:** connector projects must use Bun.
- **Fix:** if a real need for Node.js comes up, change only the SDK: publish compiled JavaScript and type files that
  Node.js can use. The connectors do not change.

### Connector tests run open-iga in a container

- **What:** the connector tests run `open-iga connector test` in one container on a network in `198.18.0.0/15`. In the
  container, the test hostnames point at a proxy with a self-signed certificate, which open-iga trusts through
  `SSL_CERT_FILE`. The proxy sends the requests to the local stand-ins.
- **Why:** open-iga has the same egress rules in tests as in production: https only, to public addresses, to the real
  hostnames. The open-iga core has no test-only way to relax them. The container changes the name lookup, the
  trusted certificates and the network only for open-iga, not for the machine.
- **Cost:** connector tests need Docker, and each connector needs a test preload with its hosts. The container starts
  once per test run, which takes some seconds, and the first run pulls the `oven/bun` image.

## Toolchain

### `extism-js` is pinned to 1.5.1

- **What:** `.github/actions/compile/action.yml` installs `extism-js` 1.5.1.
- **Why:** later versions make WASM that `@extism/extism` 2.0.0-rc13 cannot parse.
- **Fix:** update both together.
