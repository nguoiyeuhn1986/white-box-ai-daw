import type { DeviceKeyState } from "../deviceTrust";
import type { EncryptedAssetReference } from "./encryptedAssetReference";

export type EncryptedAssetRecoveryCode =
  | "ASSET_KEY_REANNOUNCEMENT_REQUIRED"
  | "ASSET_KEY_RECOVERY_DENIED"
  | "ASSET_CIPHERTEXT_UNAVAILABLE"
  | "ASSET_CIPHERTEXT_CORRUPT";

export class EncryptedAssetRecoverableError extends Error {
  readonly code: EncryptedAssetRecoveryCode;
  readonly recoverable: boolean;

  constructor(code: EncryptedAssetRecoveryCode, recoverable = true) {
    super(code);
    this.name = "EncryptedAssetRecoverableError";
    this.code = code;
    this.recoverable = recoverable;
  }
}

export interface AssetKeyReannouncementRequester {
  request(input: {
    reference: EncryptedAssetReference;
    reason: "missing-local-key" | "lost-local-escrow" | "new-group-epoch";
  }): Promise<void>;
}

/**
 * Removal prevents future download/reannouncement. It cannot revoke key or
 * plaintext material that a member legitimately obtained before removal.
 */
export async function requestEncryptedAssetKeyRecovery(input: {
  reference: EncryptedAssetReference;
  deviceState: DeviceKeyState | "removed";
  reason: "missing-local-key" | "lost-local-escrow" | "new-group-epoch";
  requester: AssetKeyReannouncementRequester;
}): Promise<never> {
  if (input.deviceState !== "active") {
    throw new EncryptedAssetRecoverableError("ASSET_KEY_RECOVERY_DENIED", false);
  }
  await input.requester.request({ reference: input.reference, reason: input.reason });
  throw new EncryptedAssetRecoverableError("ASSET_KEY_REANNOUNCEMENT_REQUIRED");
}
