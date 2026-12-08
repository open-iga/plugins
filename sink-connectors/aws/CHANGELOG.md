# @open-iga/aws-sink

## 0.6.2

### Patch Changes

- 6d429a3: Compile the connector with the renamed connector SDK CLI, `open-iga-sdk`

## 0.6.1

### Patch Changes

- 2f52851: Differentiate source and sink connector to support onboarding HR systems

## 0.6.0

### Minor Changes

- 529007d: Call AWS through the official SDK clients

## 0.5.0

### Minor Changes

- 2d3eccc: sendEmail now takes a structured credentials payload (system, loginUrl, username, password, passwordChangeRequired) instead of free-form subject/body. The Host renders the wording from a fixed template and validates the same schema, so connectors can't use it for phishing.

## 0.4.0

### Minor Changes

- 63b07ee: Adjust fetch polyfill to use host fetch instead of default fetch from Extism

## 0.3.1

### Patch Changes

- 63552d7: Adjust account id in handler schema

## 0.3.0

### Minor Changes

- a6b5a4a: Support list accounts with cursor, pass tenant info from core and support cursor for entitlement discovery

## 0.2.0

### Minor Changes

- 2b5c2cc: Move polyfill installation to buildtime

## 0.1.2

### Patch Changes

- 0adda51: Adjust connector name

## 0.1.1

### Patch Changes

- 9e7df35: Trigger dummy release

## 0.1.0

### Minor Changes

- 63fc1b1: AWS wasm release to test in core
