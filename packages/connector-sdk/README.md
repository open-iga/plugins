# @open-iga/connector-sdk

Write OpenIGA connectors in TypeScript and compile them to Extism WASM modules that the OpenIGA core runs.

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

## Known issues

Read `KNOWN_ISSUES.md` in the [repository root](https://github.com/open-iga/plugins/blob/main/KNOWN_ISSUES.md).
