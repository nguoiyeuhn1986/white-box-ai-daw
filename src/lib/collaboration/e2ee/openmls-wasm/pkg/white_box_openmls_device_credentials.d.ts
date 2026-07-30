/* tslint:disable */
/* eslint-disable */

export class DeviceCredentialOutput {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly cipherSuiteId: number;
    readonly credentialBytes: Uint8Array;
    readonly handle: string;
    readonly keyPackageBytes: Uint8Array;
    readonly keyPackageReference: string;
    readonly persistenceCapability: string;
    readonly protocolVersion: number;
    readonly signaturePublicKey: Uint8Array;
}

export function assert_persistence_mode(persistence: string): void;

export function create_device_credential(identity: string, persistence: string): DeviceCredentialOutput;

export function dispose(handle: string): boolean;

export function has_handle(handle: string): boolean;

export function initialize_openmls(): void;

export function persistence_capability(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_devicecredentialoutput_free: (a: number, b: number) => void;
    readonly assert_persistence_mode: (a: number, b: number, c: number) => void;
    readonly create_device_credential: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly devicecredentialoutput_cipherSuiteId: (a: number) => number;
    readonly devicecredentialoutput_credentialBytes: (a: number, b: number) => void;
    readonly devicecredentialoutput_handle: (a: number, b: number) => void;
    readonly devicecredentialoutput_keyPackageBytes: (a: number, b: number) => void;
    readonly devicecredentialoutput_keyPackageReference: (a: number, b: number) => void;
    readonly devicecredentialoutput_persistenceCapability: (a: number, b: number) => void;
    readonly devicecredentialoutput_signaturePublicKey: (a: number, b: number) => void;
    readonly dispose: (a: number, b: number) => number;
    readonly has_handle: (a: number, b: number) => number;
    readonly initialize_openmls: (a: number) => void;
    readonly persistence_capability: (a: number) => void;
    readonly devicecredentialoutput_protocolVersion: (a: number) => number;
    readonly __wbindgen_export: (a: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export2: (a: number, b: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export4: (a: number, b: number, c: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
