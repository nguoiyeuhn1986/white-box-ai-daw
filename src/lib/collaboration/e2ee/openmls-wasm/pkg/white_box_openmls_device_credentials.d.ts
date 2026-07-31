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

export class ProposalOutput {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly proposal: Uint8Array;
    readonly proposalReference: string;
}

export class SealedProviderEnvelope {
    free(): void;
    [Symbol.dispose](): void;
    constructor(magic: string, schema_version: number, storage_version: number, account_id: string, device_key_id: string, project_id: string, group_id: string, epoch: bigint, iv: Uint8Array, ciphertext: Uint8Array);
    readonly accountId: string;
    readonly ciphertext: Uint8Array;
    readonly deviceKeyId: string;
    readonly epoch: bigint;
    readonly groupId: string;
    readonly iv: Uint8Array;
    readonly magic: string;
    readonly projectId: string;
    readonly schemaVersion: number;
    readonly storageVersion: number;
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

export function commit_pending_proposals(group_handle: string): AddMemberOutput;

export function create_device_credential(identity: string, persistence: string): DeviceCredentialOutput;

export function create_group(identity_handle: string): GroupOutput;

export function current_epoch(group_handle: string): bigint;

export function current_members(group_handle: string): Uint32Array;

export function dispose(handle: string): boolean;

export function dispose_group(group_handle: string): boolean;

export function has_handle(handle: string): boolean;

export function initialize_openmls(): void;

export function join_group(identity_handle: string, welcome_bytes: Uint8Array): GroupOutput;

export function merge_pending_commit(group_handle: string): bigint;

export function persistence_capability(): string;

export function process_commit(group_handle: string, commit_bytes: Uint8Array): bigint;

export function process_proposal(group_handle: string, proposal_bytes: Uint8Array): string;

export function propose_add_member(group_handle: string, key_package_bytes: Uint8Array): ProposalOutput;

export function propose_remove_member(group_handle: string, leaf_index: number): ProposalOutput;

export function propose_update(group_handle: string): ProposalOutput;

export function protect_application_message(group_handle: string, plaintext: Uint8Array, authenticated_data: Uint8Array): Uint8Array;

export function remove_member(group_handle: string, leaf_index: number): AddMemberOutput;

export function restore_provider_state(crypto_key_handle: CryptoKey, sealed_envelope: SealedProviderEnvelope, expected_account_id: string, expected_device_key_id: string, expected_project_id: string, expected_group_id: string): Promise<GroupOutput>;

export function seal_provider_state(crypto_key_handle: CryptoKey, account_id: string, device_key_id: string, project_id: string, group_id: string): Promise<SealedProviderEnvelope>;

export function unprotect_application_message(group_handle: string, private_message_bytes: Uint8Array): UnprotectedMessageOutput;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_addmemberoutput_free: (a: number, b: number) => void;
    readonly __wbg_devicecredentialoutput_free: (a: number, b: number) => void;
    readonly __wbg_proposaloutput_free: (a: number, b: number) => void;
    readonly __wbg_sealedproviderenvelope_free: (a: number, b: number) => void;
    readonly add_member: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly addmemberoutput_commit: (a: number, b: number) => void;
    readonly addmemberoutput_welcome: (a: number, b: number) => void;
    readonly assert_persistence_mode: (a: number, b: number, c: number) => void;
    readonly commit_pending_proposals: (a: number, b: number, c: number) => void;
    readonly create_device_credential: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly create_group: (a: number, b: number, c: number) => void;
    readonly current_epoch: (a: number, b: number, c: number) => void;
    readonly current_members: (a: number, b: number, c: number) => void;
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
    readonly merge_pending_commit: (a: number, b: number, c: number) => void;
    readonly persistence_capability: (a: number) => void;
    readonly process_commit: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly process_proposal: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly proposaloutput_proposal: (a: number, b: number) => void;
    readonly proposaloutput_proposalReference: (a: number, b: number) => void;
    readonly propose_add_member: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly propose_remove_member: (a: number, b: number, c: number, d: number) => void;
    readonly propose_update: (a: number, b: number, c: number) => void;
    readonly protect_application_message: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly remove_member: (a: number, b: number, c: number, d: number) => void;
    readonly restore_provider_state: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
    readonly seal_provider_state: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => number;
    readonly sealedproviderenvelope_accountId: (a: number, b: number) => void;
    readonly sealedproviderenvelope_ciphertext: (a: number, b: number) => void;
    readonly sealedproviderenvelope_deviceKeyId: (a: number, b: number) => void;
    readonly sealedproviderenvelope_groupId: (a: number, b: number) => void;
    readonly sealedproviderenvelope_iv: (a: number, b: number) => void;
    readonly sealedproviderenvelope_magic: (a: number, b: number) => void;
    readonly sealedproviderenvelope_new: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: bigint, o: number, p: number, q: number, r: number) => void;
    readonly sealedproviderenvelope_projectId: (a: number, b: number) => void;
    readonly sealedproviderenvelope_schemaVersion: (a: number) => number;
    readonly sealedproviderenvelope_storageVersion: (a: number) => number;
    readonly unprotect_application_message: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly addmemberoutput_epoch: (a: number) => bigint;
    readonly groupoutput_epoch: (a: number) => bigint;
    readonly sealedproviderenvelope_epoch: (a: number) => bigint;
    readonly unprotectedmessageoutput_epoch: (a: number) => bigint;
    readonly devicecredentialoutput_protocolVersion: (a: number) => number;
    readonly __wbg_groupoutput_free: (a: number, b: number) => void;
    readonly __wbg_unprotectedmessageoutput_free: (a: number, b: number) => void;
    readonly unprotectedmessageoutput_plaintext: (a: number, b: number) => void;
    readonly unprotectedmessageoutput_authenticatedData: (a: number, b: number) => void;
    readonly __wasm_bindgen_func_elem_3975: (a: number, b: number, c: number, d: number) => void;
    readonly __wasm_bindgen_func_elem_3977: (a: number, b: number, c: number, d: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number) => void;
    readonly __wbindgen_export4: (a: number, b: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export5: (a: number, b: number, c: number) => void;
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
