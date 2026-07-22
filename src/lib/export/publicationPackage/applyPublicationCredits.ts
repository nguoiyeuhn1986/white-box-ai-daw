/**
 * Phase 7.7 — Apply publication metadata to export projections (immutable).
 */

import type { MusicXmlExportProjection } from "@/lib/export/musicxml/types";
import type { PdfEngravingProjection } from "@/lib/export/pdf/types";
import type { StandardMidiExportProjection } from "@/lib/export/midi/types";
import { sortMidiTrackEvents } from "@/lib/export/midi/eventOrdering";
import {
  projectMidiTextMetaEvents,
  projectMusicXmlCredits,
  projectPdfCredits,
  sanitizePublicationSurfaceText,
} from "./projectCredits";
import type {
  PublicationMetadata,
  PublicationMetadataPolicy,
  PublicationMidiTextPolicy,
} from "./types";

export function applyMusicXmlPublicationCredits(input: {
  projection: MusicXmlExportProjection;
  metadata: PublicationMetadata;
  policy?: PublicationMetadataPolicy;
  encodingDate?: string;
}): MusicXmlExportProjection {
  const credits = projectMusicXmlCredits({
    metadata: input.metadata,
    policy: input.policy,
    encodingDate: input.encodingDate,
  });
  return Object.freeze({
    ...input.projection,
    work: Object.freeze({
      ...input.projection.work,
      workTitle: credits.work.workTitle,
      movementTitle: credits.work.movementTitle,
      movementNumber: credits.work.movementNumber,
    }),
    identification: Object.freeze({
      ...input.projection.identification,
      ...credits.identification,
    }),
  });
}

export function applyPdfPublicationCredits(input: {
  projection: PdfEngravingProjection;
  metadata: PublicationMetadata;
}): PdfEngravingProjection {
  const credits = projectPdfCredits({ metadata: input.metadata });
  return Object.freeze({
    ...input.projection,
    metadata: Object.freeze({
      ...input.projection.metadata,
      title: sanitizePublicationSurfaceText(credits.title),
      composer: credits.author
        ? sanitizePublicationSurfaceText(credits.author)
        : input.projection.metadata.composer,
      subtitle: credits.subject
        ? sanitizePublicationSurfaceText(credits.subject)
        : input.projection.metadata.subtitle,
      copyright: credits.copyright
        ? sanitizePublicationSurfaceText(credits.copyright)
        : input.projection.metadata.copyright,
    }),
  });
}

export function applyMidiPublicationCredits(input: {
  projection: StandardMidiExportProjection;
  metadata: PublicationMetadata;
  policy?: PublicationMidiTextPolicy;
}): StandardMidiExportProjection {
  const metaEvents = projectMidiTextMetaEvents({
    metadata: input.metadata,
    policy: input.policy,
  });
  if (metaEvents.length === 0 || input.projection.tracks.length === 0) {
    return input.projection;
  }
  const [firstTrack, ...rest] = input.projection.tracks;
  const mergedEvents = sortMidiTrackEvents([
    ...metaEvents,
    ...firstTrack!.events,
  ]);
  return Object.freeze({
    ...input.projection,
    tracks: Object.freeze([
      Object.freeze({
        ...firstTrack!,
        events: Object.freeze(mergedEvents),
      }),
      ...rest,
    ]),
  });
}
