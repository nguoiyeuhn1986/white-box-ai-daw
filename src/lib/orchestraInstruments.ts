import type { TrackFamily } from "@/types/music";
import type { SoundFontName } from "@/services/sampleManifest";
import type { InstrumentFamily } from "@/types/orchestralScore";
import { getOrchestraTrackDef } from "@/lib/orchestraTrackCatalog";
import {
  canonicalComposeByStorageFamily,
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";

export interface OrchestraInstrument {
  id: string;
  label: string;
  /**
   * Note-storage bucket (`Tracks` key). For keyboard instruments this stays
   * `strings` as a legacy store adapter — use `scoreFamily` for UI/score.
   */
  family: TrackFamily;
  /** Same as `family` — explicit storage adapter name. */
  storageFamily: TrackFamily;
  /**
   * Score / picker / ordering family. Piano/Celesta/Organ are `keyboard`
   * even though notes live in the strings bucket.
   */
  scoreFamily: InstrumentFamily;
  sample: SoundFontName;
  previewPitch: string;
  /** Lệch cents để phân biệt (vd. Violin 1 / Violin 2) */
  detune?: number;
  icon?: string;
}

function fromCanonical(family: TrackFamily): OrchestraInstrument[] {
  return canonicalComposeByStorageFamily(family).map((instrument) => ({
    id: instrument.id,
    label: instrument.label,
    family: instrument.storageFamily,
    storageFamily: instrument.storageFamily,
    scoreFamily: instrument.scoreFamily,
    sample: instrument.sample,
    previewPitch: instrument.previewPitch,
    icon: instrument.icon,
    detune: instrument.detune,
  }));
}

export const ORCHESTRA_BY_FAMILY: Record<TrackFamily, OrchestraInstrument[]> = {
  strings: fromCanonical("strings"),
  woodwinds: fromCanonical("woodwinds"),
  brass: fromCanonical("brass"),
  percussion: fromCanonical("percussion"),
};

export const ALL_ORCHESTRA_INSTRUMENTS: OrchestraInstrument[] = [
  ...ORCHESTRA_BY_FAMILY.strings,
  ...ORCHESTRA_BY_FAMILY.woodwinds,
  ...ORCHESTRA_BY_FAMILY.brass,
  ...ORCHESTRA_BY_FAMILY.percussion,
];

const byId = new Map(ALL_ORCHESTRA_INSTRUMENTS.map((i) => [i.id, i]));

function sectionToScoreFamily(
  section: string | undefined
): InstrumentFamily {
  switch (section) {
    case "strings":
    case "woodwinds":
    case "brass":
    case "percussion":
    case "keyboard":
    case "choir":
      return section;
    default:
      return "other";
  }
}

export function getOrchestraInstrument(id: string): OrchestraInstrument | undefined {
  const canonicalId = resolveCanonicalInstrumentId(id);
  const legacy = byId.get(canonicalId);
  if (legacy) return legacy;

  const canonical = getCanonicalInstrument(canonicalId);
  if (canonical) {
    return {
      id: canonical.id,
      label: canonical.label,
      family: canonical.storageFamily,
      storageFamily: canonical.storageFamily,
      scoreFamily: canonical.scoreFamily,
      sample: canonical.sample,
      previewPitch: canonical.previewPitch,
      icon: canonical.icon,
      detune: canonical.detune,
    };
  }

  const def = getOrchestraTrackDef(canonicalId);
  if (!def || def.isFolder) return undefined;
  return {
    id: def.id,
    label: def.label,
    family: def.storageFamily,
    storageFamily: def.storageFamily,
    scoreFamily: sectionToScoreFamily(def.section),
    sample: (def.sample ?? "violin") as SoundFontName,
    previewPitch: "C4",
    icon: def.icon,
    detune: def.detune,
  };
}

export function getDefaultInstrumentForFamily(family: TrackFamily): string {
  return ORCHESTRA_BY_FAMILY[family][0]?.id ?? "violin1";
}

export function getInstrumentPlaybackOptions(instrumentId: string): {
  detune: number;
  sample: SoundFontName;
} {
  const inst = getOrchestraInstrument(instrumentId);
  if (inst) {
    return { detune: inst.detune ?? 0, sample: inst.sample };
  }
  return { detune: 0, sample: "acoustic_grand_piano" };
}

export function allOrchestraSampleNames(): SoundFontName[] {
  return [...new Set(ALL_ORCHESTRA_INSTRUMENTS.map((i) => i.sample))];
}
