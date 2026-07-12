import {
  asStaffId,
  type InstrumentId,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  buildDefaultVoicesForPartLayout,
} from "@/lib/notation/voices/buildDefaultVoices";
import type { PartVoiceCatalog } from "@/lib/notation/voices/types";
import type { VoiceOrdinal } from "@/lib/notation/voices/types";

const ALL_ORDINALS: readonly VoiceOrdinal[] = [1, 2, 3, 4];

/**
 * Derive Voice 1–4 definitions for each physical staff of the active part.
 * Catalog is not persisted — IDs are deterministic hashes.
 */
export function resolvePartVoiceCatalog(input: {
  instrumentId: string;
  orchestralDocument?: OrchestralScoreDocument | null;
}): PartVoiceCatalog | null {
  const document = input.orchestralDocument ?? null;
  if (!document) return null;

  const canonical = resolveCanonicalInstrumentId(input.instrumentId);
  const instrument = document.instruments.find(
    (entry) =>
      entry.legacyTrackId === input.instrumentId ||
      entry.templateKey === input.instrumentId ||
      entry.legacyTrackId === canonical ||
      entry.templateKey === canonical ||
      String(entry.id) === input.instrumentId
  );
  if (!instrument) return null;

  const staves = document.staves
    .filter((staff) => staff.instrumentId === instrument.id)
    .slice()
    .sort((a, b) => a.staffIndex - b.staffIndex);

  if (staves.length === 0) return null;

  return buildDefaultVoicesForPartLayout({
    instrumentId: instrument.id as InstrumentId,
    staves: staves.map((staff) => ({
      staffId: asStaffId(String(staff.id)),
      role:
        staff.staffIndex === 0
          ? staves.length > 1
            ? "upper"
            : "main"
          : "lower",
    })),
    additionalOrdinalsPerStaff: ALL_ORDINALS.filter((o) => o !== 1),
  });
}
