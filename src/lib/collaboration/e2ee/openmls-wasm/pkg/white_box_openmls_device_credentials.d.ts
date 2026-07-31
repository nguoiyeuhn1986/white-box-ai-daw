/* tslint:disable */
/* eslint-disable */

export class AddMemberOutput {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly commit: Uint8Array;
    readonly epoch: bigint;
    readonly welcome: Uint8Array;
}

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

export class GroupOutput {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly cipherSuiteId: number;
    readonly epoch: bigint;
    readonly groupId: string;
    readonly handle: string;
}

export class UnprotectedMessageOutput {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly authenticatedData: Uint8Array;
    readonly epoch: bigint;
    readonly plaintext: Uint8Array;
}

export function add_member(group_handle: string, key_package_bytes: Uint8Array): AddMemberOutput;

export function assert_persistence_mode(persistence: string): void;

export function create_device_credential(identity: string, persistence: string): DeviceCredentialOutput;

export function create_group(identity_handle: string): GroupOutput;

export function current_epoch(group_handle: string): bigint;

export function dispose(handle: string): boolean;

export function dispose_group(group_handle: string): boolean;

export function has_handle(handle: string): boolean;

export function initialize_openmls(): void;

export function join_group(identity_handle: string, welcome_bytes: Uint8Array): GroupOutput;

export function persistence_capability(): string;

export function process_commit(group_handle: string, commit_bytes: Uint8Array): bigint;

export function protect_application_message(group_handle: string, plaintext: Uint8Array, authenticated_data: Uint8Array): Uint8Array;

export function unprotect_application_message(group_handle: string, private_message_bytes: Uint8Array): UnprotectedMessageOutput;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_addmemberoutput_free: (a: number, b: number) => void;
    readonly __wbg_devicecredentialoutput_free: (a: number, b: number) => void;
    readonly add_member: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly addmemberoutput_commit: (a: number, b: number) => void;
    readonly addmemberoutput_welcome: (a: number, b: number) => void;
    readonly assert_persistence_mode: (a: number, b: number, c: number) => void;
    readonly create_device_credential: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly create_group: (a: number, b: number, c: number) => void;
    readonly current_epoch: (a: number, b: number, c: number) => void;
    readonly devicecredentialoutput_cipherSuiteId: (a: number) => number;
    readonly devicecredentialoutput_credentialBytes: (a: number, b: number) => void;
    readonly devicecredentialoutput_handle: (a: number, b: number) => void;
    readonly devicecredentialoutput_keyPackageBytes: (a: number, b: number) => void;
    readonly devicecredentialoutput_keyPackageReference: (a: number, b: number) => void;
    readonly devicecredentialoutput_persistenceCapability: (a: number, b: number) => void;
    readonly devicecredentialoutput_signaturePublicKey: (a: number, b: number) => void;
    readonly dispose: (a: number, b: number) => number;
    readonly dispose_group: (a: number, b: number) => number;
    readonly groupoutput_cipherSuiteId: (a: number) => number;
    readonly groupoutput_groupId: (a: number, b: number) => void;
    readonly groupoutput_handle: (a: number, b: number) => void;
    readonly has_handle: (a: number, b: number) => number;
    readonly initialize_openmls: (a: number) => void;
    readonly join_group: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly persistence_capability: (a: number) => void;
    readonly process_commit: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly protect_application_message: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly unprotect_application_message: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly addmemberoutput_epoch: (a: number) => bigint;
    readonly groupoutput_epoch: (a: number) => bigint;
    readonly unprotectedmessageoutput_epoch: (a: number) => bigint;
    readonly devicecredentialoutput_protocolVersion: (a: number) => number;
    readonly __wbg_groupoutput_free: (a: number, b: number) => void;
    readonly __wbg_unprotectedmessageoutput_free: (a: number, b: number) => void;
    readonly unprotectedmessageoutput_plaintext: (a: number, b: number) => void;
    readonly unprotectedmessageoutput_authenticatedData: (a: number, b: number) => void;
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
