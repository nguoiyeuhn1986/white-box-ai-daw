import type { TrackFamily } from "@/types/music";
import type {
  InstrumentFamily,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
  type CanonicalInstrumentDef,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ALL_ORCHESTRA_INSTRUMENTS,
  ORCHESTRA_BY_FAMILY,
  getOrchestraInstrument,
  type OrchestraInstrument,
} from "@/lib/orchestraInstruments";

function projectVisibleLegacyIds(
  document: OrchestralScoreDocument
): Set<string> {
  const ids = new Set<string>();
  for (const instrument of document.instruments) {
    if (!instrument.visible) continue;
    if (instrument.legacyTrackId) {
      ids.add(resolveCanonicalInstrumentId(instrument.legacyTrackId));
    }
    ids.add(resolveCanonicalInstrumentId(instrument.templateKey));
  }
  return ids;
}

function toOrchestraInstrument(
  def: CanonicalInstrumentDef | OrchestraInstrument
): OrchestraInstrument {
  if ("storageFamily" in def && "scoreFamily" in def) {
    return {
      id: def.id,
      label: def.label,
      family: def.storageFamily,
      storageFamily: def.storageFamily,
      scoreFamily: def.scoreFamily,
      sample: def.sample,
      previewPitch: def.previewPitch,
      icon: def.icon,
      detune: def.detune,
    };
  }
  return def;
}

function lookupInstrument(id: string): OrchestraInstrument | undefined {
  const canonicalId = resolveCanonicalInstrumentId(id);
  return (
    ALL_ORCHESTRA_INSTRUMENTS.find((instrument) => instrument.id === canonicalId) ??
    (getCanonicalInstrument(canonicalId)
      ? toOrchestraInstrument(getCanonicalInstrument(canonicalId)!)
      : undefined) ??
    getOrchestraInstrument(canonicalId)
  );
}

function storageFamilyOf(id: string): TrackFamily | undefined {
  return (
    getCanonicalInstrument(id)?.storageFamily ??
    getOrchestraInstrument(id)?.storageFamily ??
    getOrchestraInstrument(id)?.family
  );
}

/**
 * Prefer a visible instrument in the same storage family / nearest scoreOrder.
 * Used when the active part is hidden so Current Part never blanks.
 */
export function pickFallbackVisibleInstrument(
  document: OrchestralScoreDocument,
  options?: {
    preferredStorageFamily?: TrackFamily;
    previousScoreOrder?: number;
  }
): string {
  const visible = [...document.instruments]
    .filter((instrument) => instrument.visible)
    .sort((a, b) => a.scoreOrder - b.scoreOrder);

  if (visible.length === 0) return "violin1";

  const preferred = options?.preferredStorageFamily;
  if (preferred) {
    const sameFamily = visible.find((instrument) => {
      const id = resolveCanonicalInstrumentId(
        instrument.legacyTrackId ?? instrument.templateKey
      );
      return storageFamilyOf(id) === preferred;
    });
    if (sameFamily) {
      return resolveCanonicalInstrumentId(
        sameFamily.legacyTrackId ?? sameFamily.templateKey
      );
    }
  }

  const previous = options?.previousScoreOrder;
  if (previous !== undefined) {
    let best = visible[0]!;
    let bestDistance = Math.abs(best.scoreOrder - previous);
    for (const instrument of visible) {
      const distance = Math.abs(instrument.scoreOrder - previous);
      if (distance < bestDistance) {
        best = instrument;
        bestDistance = distance;
      }
    }
    return resolveCanonicalInstrumentId(
      best.legacyTrackId ?? best.templateKey
    );
  }

  return resolveCanonicalInstrumentId(
    visible[0]!.legacyTrackId ?? visible[0]!.templateKey
  );
}

/**
 * Inject active into the list only when it is still a valid project part:
 * exists in the project and visible — but missing due to family/catalog adapter gaps.
 * Never re-inject an instrument the user deliberately hid.
 */
function shouldRetainMissingActive(
  document: OrchestralScoreDocument | null,
  activeId: string
): boolean {
  if (!document) return true;
  const match = document.instruments.find(
    (instrument) =>
      resolveCanonicalInstrumentId(instrument.legacyTrackId ?? "") === activeId ||
      resolveCanonicalInstrumentId(instrument.templateKey) === activeId
  );
  if (!match) return false;
  return match.visible;
}

/**
 * Instruments available for Current Part / family picker.
 *
 * - Prefer project-visible instruments from `orchestralDocument`.
 * - Fall back to compose catalog when no document is loaded.
 * - Hidden template instruments (visible: false) stay out until enabled.
 * - Active instrument is retained only when still project-visible.
 */
export function resolveProjectPartInstruments(input: {
  activeTrack: TrackFamily;
  activeInstrument: string;
  orchestralDocument?: OrchestralScoreDocument | null;
  /** When true (Current Part), return only the active instrument. */
  partMode?: boolean;
}): OrchestraInstrument[] {
  const activeId = resolveCanonicalInstrumentId(input.activeInstrument);
  const catalog = ORCHESTRA_BY_FAMILY[input.activeTrack];
  const document = input.orchestralDocument ?? null;

  let list: OrchestraInstrument[];

  if (document) {
    const visibleIds = projectVisibleLegacyIds(document);
    list = catalog.filter((instrument) => visibleIds.has(instrument.id));

    for (const id of visibleIds) {
      if (list.some((instrument) => instrument.id === id)) continue;
      const resolved = lookupInstrument(id);
      if (!resolved) continue;
      const storage = resolved.storageFamily ?? resolved.family;
      if (storage !== input.activeTrack) continue;
      list = [...list, resolved];
    }
  } else {
    list = [...catalog];
  }

  if (
    !list.some((instrument) => instrument.id === activeId) &&
    shouldRetainMissingActive(document, activeId)
  ) {
    const active = lookupInstrument(activeId);
    if (active) list = [...list, active];
  }

  // When a project document is present, Current Part list follows project
  // scoreOrder (semantic topology), not catalog declaration order.
  if (document) {
    const orderByLegacy = new Map<string, number>();
    for (const instrument of [...document.instruments].sort(
      (a, b) => a.scoreOrder - b.scoreOrder
    )) {
      const key = resolveCanonicalInstrumentId(
        instrument.legacyTrackId ?? instrument.templateKey
      );
      if (!orderByLegacy.has(key)) {
        orderByLegacy.set(key, instrument.scoreOrder);
      }
    }
    list = [...list].sort((a, b) => {
      const ao = orderByLegacy.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const bo = orderByLegacy.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      return a.id.localeCompare(b.id);
    });
  }

  if (input.partMode) {
    const activeOnly = list.filter((instrument) => instrument.id === activeId);
    if (activeOnly.length > 0) return activeOnly;
    // Active was hidden / removed — do not revive it; show first visible part.
    return list.slice(0, 1);
  }

  return list;
}

/**
 * Toggle instrument (+ staves) visibility on the orchestral document.
 * Keeps Full Score hide/show and Current Part availability in sync.
 * Preserves unrelated `noteRouting` assignments.
 */
export function setDocumentInstrumentVisible(
  document: OrchestralScoreDocument,
  legacyOrTemplateId: string,
  visible: boolean
): OrchestralScoreDocument {
  const id = resolveCanonicalInstrumentId(legacyOrTemplateId);
  const target = document.instruments.find(
    (instrument) =>
      instrument.legacyTrackId === id ||
      instrument.templateKey === id ||
      resolveCanonicalInstrumentId(instrument.legacyTrackId ?? "") === id ||
      resolveCanonicalInstrumentId(instrument.templateKey) === id
  );
  if (!target) return document;

  const instruments = document.instruments.map((instrument) =>
    instrument.id === target.id ? { ...instrument, visible } : instrument
  );
  const staves = document.staves.map((staff) =>
    staff.instrumentId === target.id ? { ...staff, visible } : staff
  );

  return {
    ...document,
    instruments,
    staves,
    // Explicitly keep routing / fingerprint — visibility is topology-only.
    noteRouting: document.noteRouting,
  };
}

export function scoreFamilyOfInstrument(
  instrument: Pick<OrchestraInstrument, "id" | "scoreFamily">
): InstrumentFamily {
  return (
    instrument.scoreFamily ??
    getCanonicalInstrument(instrument.id)?.scoreFamily ??
    "other"
  );
}
