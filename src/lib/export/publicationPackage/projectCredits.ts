/**
 * Phase 7.7 — Format-specific publication credit projection.
 */

import type { MusicXmlIdentificationProjection } from "@/lib/export/musicxml/types";
import type { MidiTrackEventProjection } from "@/lib/export/midi/types";
import type {
  PublicationMetadata,
  PublicationMetadataPolicy,
  PublicationMidiTextPolicy,
} from "./types";

const ENCODING_SOFTWARE = "white-box-ai-daw";

export type ProjectedMusicXmlCredits = {
  readonly work: {
    readonly workTitle?: string;
    readonly movementTitle?: string;
    readonly movementNumber?: string;
  };
  readonly identification: MusicXmlIdentificationProjection & {
    readonly arranger?: string;
    readonly lyricist?: string;
    readonly rights?: string;
    readonly encodingDescription?: string;
    readonly encodingSoftware?: string;
    readonly encodingDate?: string;
  };
};

export type ProjectedPdfCredits = {
  readonly title: string;
  readonly author?: string;
  readonly subject?: string;
  readonly keywords?: string;
  readonly creator: string;
  readonly copyright?: string;
};

export function projectMusicXmlCredits(input: {
  metadata: PublicationMetadata;
  policy?: PublicationMetadataPolicy;
  encodingDate?: string;
}): ProjectedMusicXmlCredits {
  const encodingSoftware = input.policy?.encodingSoftware ?? ENCODING_SOFTWARE;
  const encodingDescription =
    input.policy?.encodingDescription ?? "MusicXML export";
  return Object.freeze({
    work: Object.freeze({
      workTitle: input.metadata.title,
      movementTitle: input.metadata.movementTitle,
      movementNumber: input.metadata.movementNumber,
    }),
    identification: Object.freeze({
      title: input.metadata.title,
      composer: input.metadata.composer,
      arranger: input.metadata.arranger ?? input.metadata.orchestrator,
      lyricist: input.metadata.lyricist,
      rights: input.metadata.copyright,
      encodingDescription,
      encodingSoftware,
      encodingDate: input.encodingDate,
    }),
  });
}

export function projectPdfCredits(input: {
  metadata: PublicationMetadata;
}): ProjectedPdfCredits {
  const keywords = [
    input.metadata.movementTitle,
    input.metadata.workNumber,
    input.metadata.publisher,
  ]
    .filter(Boolean)
    .join("; ");
  return Object.freeze({
    title: input.metadata.title,
    author: input.metadata.composer,
    subject: input.metadata.subtitle ?? input.metadata.movementTitle,
    keywords: keywords || undefined,
    creator: ENCODING_SOFTWARE,
    copyright: input.metadata.copyright,
  });
}

export function projectMidiTextMetaEvents(input: {
  metadata: PublicationMetadata;
  policy?: PublicationMidiTextPolicy;
}): readonly MidiTrackEventProjection[] {
  const events: MidiTrackEventProjection[] = [];
  if (input.policy?.includeCopyright !== false && input.metadata.copyright) {
    events.push({
      kind: "copyright",
      tick: 0,
      text: input.metadata.copyright,
    });
  }
  if (input.policy?.includeTrackNames !== false && input.metadata.title) {
    events.push({
      kind: "trackName",
      tick: 0,
      name: input.metadata.title,
    });
  }
  return Object.freeze(events);
}

export function sanitizePublicationSurfaceText(value: string): string {
  return value
    .replace(/[\\\/][^\s]+/g, "")
    .replace(/[A-Za-z]:\\/g, "")
    .replace(/\b(?:C:|Users|home|tmp|var)\b/gi, "")
    .trim();
}
