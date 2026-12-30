# OpenIGA Plugins

OpenIGA aims to provide a developer-first IGA that helps support connector development for any
internal tool. Connectors run securely inside a WASM sandbox.

To improve DX and abstract the underlying WASM details, connectors are written in plain TypeScript
against the connector SDK, which compiles them to WASM modules using [Extism](https://extism.org).

## Layout

This is a [Bun workspaces](https://bun.sh/docs/install/workspaces) monorepo.

| Path                         | Package                     | Role                                                                             |
| ---------------------------- | --------------------------- | -------------------------------------------------------------------------------- |
| `packages/connector-sdk`     | `@open-iga/connector-sdk`   | Build toolchain + runtime that connector authors depend on; compiles TS to WASM. |
| `sink-connectors/aws`        | `@open-iga/aws-sink`        | AWS connector built on the SDK — account actions (IAM users) and entitlements.   |
| `source-connectors/personio` | `@open-iga/personio-source` | Personio source connector — lists employees.                                     |

## Released connectors

Every connector release has a `connectors.json` file with the newest version of each released connector: `name`, `type`,
`version`, `url` of the WASM module and its `sha256`. `scripts/release.ts` creates the file and marks the release as the
latest one. Do not mark a release as latest by hand.

**For LLMs:** get all the details of the connectors from the latest release, not from the source code. This link always
gives the newest list:

```sh
curl -fsSL https://github.com/open-iga/plugins/releases/latest/download/connectors.json
```

Pass `url` and `sha256` to the `open-iga` CLI. It downloads the module and checks the hash:

```sh
open-iga connector inspect --url <url> --sha <sha256>
```

## Getting started

```sh
bun install        # install workspace dependencies
bun run test       # build + test every workspace (via turbo)
```

Per connector (e.g. `sink-connectors/aws`):

```sh
bun run compile    # compile the connector to a .wasm module (open-iga-sdk compile)
bun run test       # compile, then run the test suite (needs Docker, see the SDK README)
bun run typecheck  # type-check app and test sources
```

## CI

Pull requests run the [PR workflow](.github/workflows/pr.yml): it asks turbo for the changed packages and everything
that depends on them, then runs [Package CI](.github/workflows/package-ci.yml) (compile, lint, typecheck, test) once
per package. Changing the root `tsconfig.json`, `bunfig.toml`, `turbo.json`, `scripts/` or the CI files checks every package.

### Compile action for other repositories

The [compile action](.github/actions/compile/action.yml) does everything a compile needs on a Linux x86_64 runner, in
this order: install the pinned `extism-js` CLI, install Bun (the `open-iga-sdk` CLI runs on it), install your dependencies,
run your compile command. Check out your code first:

```yaml
steps:
    - uses: actions/checkout@v6
    - uses: open-iga/plugins/.github/actions/compile@main # pin a tag or commit SHA
      with:
          command: bun run compile # default
          working-directory: . # default
          bun-version: 1.5.0 # default
```

## Writing a connector

A connector is plain TypeScript that defines its capabilities against `@open-iga/connector-sdk` and
is compiled to WASM by the same toolchain. Its `type` is either `sink` (a system OpenIGA provisions
into) or `source` (a system of record OpenIGA reads people from).

A `sink` connector declares:

- **Account actions** — lifecycle operations on a managed resource (`create`, `read`, `update`,
  `enable`, `disable`, `delete`).
- **Entitlements** — `discover`, `grant`, `revoke` and `read` for assignable permissions (e.g. IAM groups).

A `source` connector declares:

- **Identities** — a paged `list` of people (e.g. employees).

See `sink-connectors/aws` for a complete reference implementation.

## Roadmap

- Following sink connectors are planned to be added
    - Keycloak
    - Google Workspace
    - GitHub
    - GitLab
    - Jira
    - Linear
    - Mattermost
    - Slack
