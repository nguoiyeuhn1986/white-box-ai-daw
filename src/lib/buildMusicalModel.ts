import type { MusicalModel } from "@/harmony/transposition/types";
import type { Note, Tracks } from "@/types/music";

/** Xây MusicalModel từ state store (không notation layout). */
export function buildMusicalModelFromStore(input: {
  key: string;
  tracks: Tracks;
  measureChords: Record<number, string>;
  clipboard?: Note[];
}): MusicalModel {
  return {
    key: input.key,
    tracks: input.tracks,
    measureChords: { ...input.measureChords },
    clipboard: input.clipboard ? [...input.clipboard] : undefined,
  };
}
