export type OpenMlsWasmCredentialOutput = Readonly<{
  readonly handle: string;
  readonly protocolVersion: number;
  readonly cipherSuiteId: number;
  readonly persistenceCapability: string;
  readonly credentialBytes: Uint8Array;
  readonly signaturePublicKey: Uint8Array;
  readonly keyPackageBytes: Uint8Array;
  readonly keyPackageReference: string;
  free(): void;
}>;

export type OpenMlsWasmGroupOutput = Readonly<{
  readonly handle: string;
  readonly groupId: string;
  readonly epoch: bigint;
  readonly cipherSuiteId: number;
  free(): void;
}>;

export type OpenMlsWasmAddMemberOutput = Readonly<{
  readonly commit: Uint8Array;
  readonly welcome: Uint8Array;
  readonly epoch: bigint;
  free(): void;
}>;

export type OpenMlsWasmUnprotectedMessageOutput = Readonly<{
  readonly plaintext: Uint8Array;
  readonly authenticatedData: Uint8Array;
  readonly epoch: bigint;
  free(): void;
}>;

export type OpenMlsWasmModule = Readonly<{
  initialize_openmls(): void;
  persistence_capability(): string;
  assert_persistence_mode(persistence: string): void;
  create_device_credential(
    identity: string,
    persistence: string
  ): OpenMlsWasmCredentialOutput;
  create_group?(identityHandle: string): OpenMlsWasmGroupOutput;
  add_member?(
    groupHandle: string,
    keyPackage: Uint8Array
  ): OpenMlsWasmAddMemberOutput;
  process_commit?(groupHandle: string, commit: Uint8Array): bigint;
  join_group?(
    identityHandle: string,
    welcome: Uint8Array
  ): OpenMlsWasmGroupOutput;
  current_epoch?(groupHandle: string): bigint;
  protect_application_message?(
    groupHandle: string,
    plaintext: Uint8Array,
    authenticatedData: Uint8Array
  ): Uint8Array;
  unprotect_application_message?(
    groupHandle: string,
    privateMessage: Uint8Array
  ): OpenMlsWasmUnprotectedMessageOutput;
  dispose_group?(groupHandle: string): boolean;
  dispose(handle: string): boolean;
}>;

type OpenMlsWasmImporter = () => Promise<OpenMlsWasmModule>;
type GeneratedOpenMlsWasmModule = OpenMlsWasmModule &
  Readonly<{
    default(input?: {
      module_or_path?: URL | BufferSource | WebAssembly.Module;
    }): Promise<unknown>;
  }>;

let modulePromise: Promise<OpenMlsWasmModule> | undefined;

function assertSecureBrowserRuntime(allowNodeTestRuntime: boolean): void {
  if (!allowNodeTestRuntime && typeof window === "undefined") {
    throw new Error("MLS_WASM_BROWSER_RUNTIME_REQUIRED");
  }
  if (
    typeof globalThis.crypto?.getRandomValues !== "function" ||
    !globalThis.crypto.subtle
  ) {
    throw new Error("MLS_SECURE_RANDOM_UNAVAILABLE");
  }
}

const importGeneratedOpenMlsWasm: OpenMlsWasmImporter = async () => {
  const wasmBindings = (await import(
    "./openmls-wasm/pkg/white_box_openmls_device_credentials.js"
  )) as GeneratedOpenMlsWasmModule;
  await wasmBindings.default({
    module_or_path: new URL(
      "./openmls-wasm/pkg/white_box_openmls_device_credentials_bg.wasm",
      import.meta.url
    ),
  });
  return wasmBindings;
};

export async function loadOpenMlsWasm(input?: {
  allowNodeTestRuntime?: boolean;
  importer?: OpenMlsWasmImporter;
}): Promise<OpenMlsWasmModule> {
  assertSecureBrowserRuntime(input?.allowNodeTestRuntime === true);
  if (!modulePromise) {
    const importer = input?.importer ?? importGeneratedOpenMlsWasm;
    modulePromise = importer()
      .then((wasmBindings) => {
        wasmBindings.initialize_openmls();
        if (wasmBindings.persistence_capability() !== "ephemeral") {
          throw new Error("MLS_PERSISTENCE_CAPABILITY_UNSUPPORTED");
        }
        return wasmBindings;
      })
      .catch((error: unknown) => {
        modulePromise = undefined;
        throw error;
      });
  }
  return modulePromise;
}

export function resetOpenMlsWasmLoaderForTests(): void {
  modulePromise = undefined;
}
