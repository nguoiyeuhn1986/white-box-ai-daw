/**
 * Phase 7.7 — Normalize publication metadata from canonical snapshots.
 */

import type { CanonicalExportSnapshot } from "@/lib/export/types";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type {
  PublicationMetadata,
  PublicationMetadataOverrides,
  PublicationMetadataPolicy,
} from "./types";
import { sanitizePublicationSurfaceText } from "./projectCredits";

function cleanOptional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? sanitizePublicationSurfaceText(trimmed) : undefined;
}

export function normalizePublicationMetadata(input: {
  snapshot: CanonicalExportSnapshot;
  overrides?: PublicationMetadataOverrides;
  policy?: PublicationMetadataPolicy;
}): {
  readonly metadata: PublicationMetadata;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const baseTitle =
    cleanOptional(input.overrides?.title) ??
    cleanOptional(input.snapshot.metadata.title) ??
    "Untitled Score";

  if (!baseTitle.trim()) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_METADATA_INVALID,
        "error",
        "Publication metadata requires a title",
        ["title"]
      )
    );
  }

  const metadata: PublicationMetadata = Object.freeze({
    title: baseTitle,
    subtitle: cleanOptional(input.overrides?.subtitle),
    movementTitle: cleanOptional(input.overrides?.movementTitle),
    movementNumber: cleanOptional(input.overrides?.movementNumber),
    composer:
      cleanOptional(input.overrides?.composer) ??
      cleanOptional(input.snapshot.metadata.composer),
    arranger: cleanOptional(input.overrides?.arranger),
    orchestrator: cleanOptional(input.overrides?.orchestrator),
    lyricist: cleanOptional(input.overrides?.lyricist),
    copyright: cleanOptional(input.overrides?.copyright),
    publisher: cleanOptional(input.overrides?.publisher),
    workNumber: cleanOptional(input.overrides?.workNumber),
    language: cleanOptional(input.overrides?.language),
    customCredits: Object.freeze(
      [...(input.overrides?.customCredits ?? [])].map((credit) =>
        Object.freeze({
          role: credit.role,
          name: credit.name.trim(),
          label: cleanOptional(credit.label),
        })
      )
    ),
  });

  if (input.policy?.requireComposer && !metadata.composer) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_REQUIRED_CREDIT_MISSING,
        "error",
        "Publication policy requires composer credit",
        ["composer"]
      )
    );
  }
  if (input.policy?.requireCopyright && !metadata.copyright) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_REQUIRED_CREDIT_MISSING,
        "error",
        "Publication policy requires copyright text",
        ["copyright"]
      )
    );
  }

  return {
    metadata,
    diagnostics: Object.freeze(diagnostics),
  };
}
