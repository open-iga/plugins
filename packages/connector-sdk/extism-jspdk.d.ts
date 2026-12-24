// The Extism JS PDK globals that the SDK uses. Only these members are declared: add a member when the SDK starts to use it.
// The @extism/js-pdk types cannot be referenced from an installed SDK, because its package exports hide them.
declare type I64 = number | bigint;

interface MemoryHandle {
    offset: I64;
    readJsonObject<T = unknown>(): T;
    free(): void;
}

declare var Memory: {
    fromString(value: string): MemoryHandle;
    find(offset: I64): MemoryHandle;
};

declare var Host: {
    inputString(): string;
    outputString(output: string): boolean;
    getFunctions(): import('extism:host').user;
};

// Host capabilities the runtime provides to connectors. These are wasm imports the Host
// resolves; the same signatures are emitted into the generated interface .d.ts so `extism-js`
// wires the import at compile time (see codegen.plugin.ts).
declare module 'extism:host' {
    interface user {
        // offset of a JSON EmailPayload in wasm memory -> 0 ok / non-zero failure
        sendEmail(offset: I64): I64;
        // offset of a JSON {url, method, headers, body} in wasm memory -> offset of a JSON {status, body, error?} (0 on failure)
        fetch(offset: I64): I64;
    }
}
