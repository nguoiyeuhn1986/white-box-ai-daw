/**
 * Phase 7.7 — Publication package identity helpers.
 */

import { stableExportFingerprint } from "@/lib/export/serialize";

export type PublicationPackageId = string & {
  readonly __brand: "PublicationPackageId";
};

export type PublicationPackageRequestId = string & {
  readonly __brand: "PublicationPackageRequestId";
};

export function asPublicationPackageId(value: string): PublicationPackageId {
  return value as PublicationPackageId;
}

export function asPublicationPackageRequestId(
  value: string
): PublicationPackageRequestId {
  return value as PublicationPackageRequestId;
}

export function derivedPublicationPackageId(input: {
  snapshotId: string;
  requestId: string;
  packageFingerprint: string;
}): PublicationPackageId {
  return asPublicationPackageId(
    stableExportFingerprint([
      "publication-package",
      input.snapshotId,
      input.requestId,
      input.packageFingerprint,
    ])
  );
}
