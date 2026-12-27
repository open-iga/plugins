---
'@open-iga/connector-sdk': minor
---

Run connector tests on the `open-iga connector test` CLI instead of a mocked runtime.

- Remove `createMockedHost` and `@extism/extism`.
- Add `setupTestContainer` and `createTestHost` to run compiled connectors in a container with the same egress, TLS, config, and resource limits as `open-iga serve`.
- Download and verify the Linux `open-iga` binary once into `~/.cache/open-iga/bin` (`OPEN_IGA_BIN` overrides it).
- Start the container on the first `createTestHost` call, warm the WASM cache once, and clean up containers and networks on exit.
- Write the compiled WASM and manifest to a `.partial` file before renaming it into place.
