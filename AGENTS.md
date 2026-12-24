# open-iga plugins

The connector SDK and the connectors of open-iga. Connectors are written in TypeScript and compiled to Extism WASM
modules that the open-iga core runs. A serious, long-lived project, not a prototype.

- `packages/connector-sdk/`: `@open-iga/connector-sdk`, published to npm. The build command, the dispatcher, the
  runtime polyfills and the test host.
- `sink-connectors/`: connectors that manage accounts and entitlements, for example `aws`. Use `aws` as the example.
- `source-connectors/`: connectors that read people from an HR system, for example `personio`.
- `KNOWN_ISSUES.md`: the workarounds and why they exist. Read it before you change the SDK or the toolchain.

## How to work

- One small step at a time. Keep prose short.
- Write in Simplified Technical English.
- Do not change anything outside the task scope. Report out-of-scope problems only if they are major.
- Do not make design decisions for me. When a choice is mine, list the options with a recommendation and wait.
- Review findings (CodeRabbit, code review): check the finding against the code first, and say whether it is valid and
  what it costs before changing anything.
- I review all the work, so do not commit or push unless I ask.
- Commits: `feat:`, `fix:`, `refactor:` or `chore:` prefix, one line with a precise summary. Leave PR descriptions
  empty; CodeRabbit fills them in.
- Add a changeset in `.changeset/` when a connector or the SDK changes.
- When you add a workaround, add it to `KNOWN_ISSUES.md`. When its cause is fixed, remove it.
- Never create huge PRs. Use stacked PRs when a change has more than 1000 lines (not counting generated code) or more
  than 25 files.

## Commands

Bun only (see `KNOWN_ISSUES.md`). `extism-js` 1.5.1 must be on the `PATH` to compile.

- Install: `bun install`
- Compile a connector: `bun run compile` in its folder
- Test: `bun run test` in the package folder, after compile. AWS e2e tests need Docker.
- Typecheck: `bun run typecheck`
- Lint: `bun run lint`
- Format: `bun fmt`

## Code style

- Treat comments as a maintenance liability; leave comments only when something is not trivial and make sure it is one
  line, two at most, simple English, say what the code does.
    - Preserve useful rationale and required documentation, and update or remove comments made stale by your changes.
    - Link the official API documentation above each API call.
    - Do not name libraries in comments. Name the role, for example "the validator".
- Prefer clear, domain-specific variable and function names and small, focused functions with one responsibility.
    - Descriptive names. No `res`, `tmp`, `cfg`.
    - Function names start with a verb: `toX` maps, `buildX` builds, `getX` gets.
- Blank line before `return`, and between consecutive `if` blocks.
- Put all types together at the top of the file, and functions below them.
- Use `type`, not `interface`, for argument and data shapes.
- Use arrow functions and named exports. The connector entry file also default-exports the connector.
- No `any`. Parse unknown data with a `zod/mini` schema.
- No nested ternaries.
- Favor the standard library and the runtime polyfills over a new dependency.
- Pin every dependency version in the root `package.json` catalog. `bunfig.toml` blocks versions younger than 5 days.
  Do not bypass this.

## Connectors

The detailed guide is the `build-connector` skill in `.claude/skills/`.

- Use the official SDK of the vendor. Write requests by hand only when its runtime gaps cannot be fixed; tell me first.
- Keep vendor code in the connector. Change the SDK only for features that all connectors can use.
- Use only `@open-iga/connector-sdk` for the host. Do not use the Extism globals (`Host`, `Config`, `Memory`, `Var`).
- Every operation must be idempotent: the host can run it more than once.
- List every method and URL that an operation calls in its `endpoints`. The host blocks all other requests.
- Never return secrets from an operation. Send credentials with `sendEmail`.
- Check config values before you put them in a URL.
- The WASM runs in QuickJS, not Node or a browser: no timers, no `AbortController`, no streams. A test that passes in
  Bun can fail in the WASM, so compile and run one real call early.

## Tests

- Tests cover a use case of the connector or the SDK. No tests for technical detail, no test fatigue.
- Include the "already exists" and "not found" cases for account and entitlement operations.
- Report the change in WASM size.
