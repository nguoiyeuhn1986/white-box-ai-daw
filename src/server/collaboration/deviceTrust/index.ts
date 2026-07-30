export {
  assertEd25519PublicKeyJwk,
  computeDevicePublicKeyFingerprint,
  copyDevicePublicKeyJwk,
  createDeviceEnrollmentProofPayload,
  verifyDeviceEnrollmentProof,
  verifySignedClientOperation,
} from "./cryptography";

export {
  DEFAULT_DEVICE_ENROLLMENT_CHALLENGE_TTL_MS,
  createDeviceTrustRegistryService,
  createInMemoryDeviceTrustRegistryRepository,
  type DeviceTrustRegistryService,
  type DeviceTrustRegistryServiceOptions,
} from "./registry";

export {
  createPostgresDeviceTrustRegistryRepository,
  mapDeviceEnrollmentChallengeRow,
  mapDurableDeviceKeyRow,
} from "./postgresRepository";

export {
  DEVICE_TRUST_POSTGRES_SCHEMA_VERSION,
  DEVICE_TRUST_POSTGRES_UP_MIGRATION,
  DEVICE_TRUST_POSTGRES_DOWN_MIGRATION,
  applyDeviceTrustPostgresMigration,
  rollbackDeviceTrustPostgresMigration,
  validateDeviceTrustPostgresMigration,
  type DeviceTrustPostgresMigrationResult,
} from "./postgresSchema";

export {
  DeviceTrustRegistryError,
  type CompleteDeviceEnrollmentInput,
  type DeviceEnrollmentChallenge,
  type DeviceEnrollmentProofFields,
  type DeviceOperationVerificationCode,
  type DeviceOperationVerificationResult,
  type DeviceTrustRegistryErrorCode,
  type DeviceTrustRegistryRepository,
  type DurableDeviceKeyRecord,
  type FinalizeDeviceEnrollmentInput,
  type FinalizeDeviceEnrollmentOutcome,
  type IssueDeviceEnrollmentChallengeInput,
  type SignedEnvelopeBindings,
  type TransitionDeviceKeyInput,
  type UpdateDeviceKeyOutcome,
  type VerifyRegisteredDeviceOperationInput,
} from "./types";

export {
  createDeviceTrustRejectionAudit,
  isVerifiedDeviceOperationFor,
  verifyDeviceTrustedOperation,
  type DeviceTrustEnforcementErrorCode,
  type DeviceTrustEnforcementResult,
  type VerifiedDeviceOperation,
  type VerifyDeviceTrustedOperationInput,
} from "./enforcement";
