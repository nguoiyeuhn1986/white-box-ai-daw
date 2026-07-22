/**
 * Phase 7.1 — Deterministic export source fingerprint.
 */

import type { MeasureId } from "@/types/orchestralScore";
import { serializeCanonical, stableExportFingerprint } from "./serialize";
import type {
  CanonicalExportSnapshot,
  ResolvedExportScope,
  ScoreExportOptions,
  ScoreExportRequest,
  ScoreExportScope,
} from "./types";

function scopeFingerprintParts(scope: ScoreExportScope): string[] {
  switch (scope.type) {
    case "fullScore":
      return ["fullScore"];
    case "currentPart":
      return ["currentPart", String(scope.partDefinitionId)];
    case "partSet":
      return ["partSet", ...[...scope.partDefinitionIds].map(String).sort()];
    case "measureRange":
      return [
        "measureRange",
        String(scope.startMeasureId),
        String(scope.endMeasureId),
        scope.surface.type,
        ...(scope.surface.type === "part"
          ? [String(scope.surface.partDefinitionId)]
          : []),
      ];
    default:
      return [];
  }
}

function optionsFingerprintParts(options: ScoreExportOptions): string[] {
  return [
    options.pitchDisplay ?? "concert",
    String(options.includeHiddenStaves ?? false),
    String(options.includeGenerationProvenance ?? false),
    options.midi?.interpretationMode ?? "notationAccurate",
    options.midi?.trackPolicy ?? "partDefinition",
    options.midi?.portableMappingProfileId ?? "",
    String(options.midi?.reservePercussionChannel ?? false),
    options.pdf?.layoutProfileId ?? "",
    options.pdf?.pageTemplateId ?? "",
    String(options.pdf?.embedFonts ?? true),
    options.pdf?.deterministicDate ?? "",
  ];
}

export function computeExportSourceFingerprint(input: {
  documentId: string;
  scoreRevision: number;
  scope: ScoreExportScope;
  options: ScoreExportOptions;
  resolvedScope: ResolvedExportScope;
  metadata: CanonicalExportSnapshot["metadata"];
  timeline: CanonicalExportSnapshot["timeline"];
  scoreEvents: CanonicalExportSnapshot["scoreEvents"];
  notation: CanonicalExportSnapshot["notation"];
  instruments: CanonicalExportSnapshot["instruments"];
  parts: CanonicalExportSnapshot["parts"];
  orchestralSemantics: CanonicalExportSnapshot["orchestralSemantics"];
  engravingDirectives: CanonicalExportSnapshot["engravingDirectives"];
  generationProvenance?: CanonicalExportSnapshot["generationProvenance"];
}): string {
  const parts: string[] = [
    input.documentId,
    String(input.scoreRevision),
    input.metadata.title,
    input.metadata.composer ?? "",
    input.metadata.timeSignature,
    String(input.metadata.globalTempo),
    input.metadata.globalKey,
    ...scopeFingerprintParts(input.scope),
    ...optionsFingerprintParts(input.options),
    ...input.resolvedScope.instrumentIds.map(String).sort(),
    ...input.resolvedScope.staffIds.map(String).sort(),
    ...input.resolvedScope.partDefinitionIds.map(String).sort(),
    ...input.resolvedScope.measureIds.map(String).sort(),
    ...input.resolvedScope.layoutProfileIds.map(String).sort(),
    serializeCanonical(input.timeline),
    serializeCanonical(input.scoreEvents),
    serializeCanonical(input.instruments),
    serializeCanonical(input.parts),
    serializeCanonical(input.notation.notes),
    serializeCanonical(input.notation.noteRouting),
    serializeCanonical(input.notation.expressiveMarks ?? {}),
    serializeCanonical(input.notation.performanceMarks ?? {}),
    serializeCanonical(input.notation.ties ?? {}),
    serializeCanonical(input.notation.slurs ?? {}),
    serializeCanonical(input.orchestralSemantics),
    serializeCanonical({
      layoutProfiles: input.engravingDirectives.layoutProfiles,
      engravingDirectives: input.engravingDirectives.engravingDirectives,
      pageTemplates: input.engravingDirectives.pageTemplates,
      layoutSettings: input.engravingDirectives.layoutSettings,
    }),
  ];

  if (input.generationProvenance) {
    parts.push(serializeCanonical(input.generationProvenance));
  }

  return stableExportFingerprint(parts);
}

export function fingerprintMatchesRequest(
  fingerprint: string,
  request: ScoreExportRequest,
  resolvedScope: ResolvedExportScope,
  semantic: Omit<
    Parameters<typeof computeExportSourceFingerprint>[0],
    "documentId" | "scoreRevision" | "scope" | "options" | "resolvedScope"
  >
): boolean {
  return (
    fingerprint ===
    computeExportSourceFingerprint({
      documentId: request.documentId,
      scoreRevision: request.expectedRevision,
      scope: request.scope,
      options: request.options,
      resolvedScope,
      ...semantic,
    })
  );
}

export function destinationExcludedFromFingerprint(
  destination: ScoreExportRequest["destination"]
): boolean {
  void destination;
  return true;
}

export function measureIdsInOrder(measureIds: readonly MeasureId[]): MeasureId[] {
  return [...measureIds].sort((a, b) => String(a).localeCompare(String(b)));
}
