/**
 * Phase 7.3 — Project canonical export snapshots into Standard MIDI projections.
 */

import type {
  CanonicalExportSnapshot,
  ExportNoteSnapshot,
  ScoreExportRequest,
} from "@/lib/export/types";
import type { ExportProjectionResult } from "@/lib/export/types";
import type { TrackFamily } from "@/types/music";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { DeterministicChannelAllocator } from "./channelAllocation";
import { buildPerformanceInterpretedEvents } from "./buildInterpretedEvents";
import {
  buildKeySignatureMetaEvents,
  buildTempoMetaEvents,
  buildTimeSignatureMetaEvents,
  scoreEndBeat,
} from "./buildMetaEvents";
import {
  buildNotationAccurateSpans,
  spansToNoteEvents,
} from "./buildNoteEvents";
import { sortMidiTrackEvents } from "./eventOrdering";
import { beatNumberToTicks, beatsToRational, computePpqFromRationals } from "./ppq";
import {
  resolvePortableMappingProfile,
} from "./portableMapping";
import type { PortableMappingProfile } from "./types";
import type {
  MidiExportTrackProjection,
  MidiTrackEventProjection,
  StandardMidiExportProjection,
} from "./types";

type TrackBucket = {
  readonly id: string;
  readonly name: string;
  readonly sourcePartDefinitionId?: string;
  readonly sourceInstrumentIds: readonly string[];
  readonly isPercussion: boolean;
  readonly notes: readonly ExportNoteSnapshot[];
};

function trackBucketsFromPolicy(
  snapshot: CanonicalExportSnapshot,
  trackPolicy: "partDefinition" | "instrument" | "canonicalTrack"
): TrackBucket[] {
  if (trackPolicy === "partDefinition") {
    return snapshot.parts.map((part) => ({
      id: `part:${String(part.id)}`,
      name: part.name,
      sourcePartDefinitionId: String(part.id),
      sourceInstrumentIds: part.instrumentIds.map(String),
      isPercussion: part.instrumentIds.some((instrumentId) =>
        snapshot.instruments.some(
          (inst) =>
            String(inst.id) === String(instrumentId) &&
            inst.family === "percussion"
        )
      ),
      notes: snapshot.notation.notes.filter((note) =>
        part.instrumentIds.some((id) => String(id) === String(note.instrumentId))
      ),
    }));
  }

  if (trackPolicy === "instrument") {
    return snapshot.instruments.map((instrument) => ({
      id: `instrument:${String(instrument.id)}`,
      name: instrument.displayName,
      sourceInstrumentIds: [String(instrument.id)],
      isPercussion: instrument.family === "percussion",
      notes: snapshot.notation.notes.filter(
        (note) => String(note.instrumentId) === String(instrument.id)
      ),
    }));
  }

  const families: TrackFamily[] = ["strings", "woodwinds", "brass", "percussion"];
  return families.map((family) => ({
    id: `track:${family}`,
    name: family,
    sourceInstrumentIds: snapshot.instruments
      .filter((inst) => {
        const notes = snapshot.notation.notes.filter((n) => n.trackFamily === family);
        return notes.some((n) => String(n.instrumentId) === String(inst.id));
      })
      .map((inst) => String(inst.id)),
    isPercussion: family === "percussion",
    notes: snapshot.notation.notes.filter((note) => note.trackFamily === family),
  }));
}

function spanNeedsPercussionMapping(
  bucket: TrackBucket,
  span: { percussionSoundId?: string }
): boolean {
  return bucket.isPercussion || Boolean(span.percussionSoundId);
}

function applyPercussionMapping(
  spans: ReturnType<typeof buildNotationAccurateSpans>["spans"],
  bucket: TrackBucket,
  profile: PortableMappingProfile | null,
  channel: number,
  ticksPerQuarter: number,
  diagnostics: ExportDiagnostic[]
): MidiTrackEventProjection[] {
  const events: MidiTrackEventProjection[] = [];
  for (const span of spans) {
    if (!spanNeedsPercussionMapping(bucket, span)) {
      const converted = spansToNoteEvents([span], channel, ticksPerQuarter);
      diagnostics.push(...converted.diagnostics);
      events.push(...converted.events);
      continue;
    }
    if (!profile) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_PORTABLE_MAPPING_REQUIRED,
          "error",
          "Portable percussion mapping profile is required for percussion export",
          [span.sourceNoteId]
        )
      );
      continue;
    }
    if (!span.percussionSoundId || !profile.percussion[String(span.percussionSoundId)]) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_PERCUSSION_MAPPING_MISSING,
          "error",
          `Missing portable percussion mapping for sound ${span.percussionSoundId ?? "unknown"}`,
          [span.sourceNoteId]
        )
      );
      continue;
    }
    const mapping = profile.percussion[String(span.percussionSoundId)]!;
    const start = beatNumberToTicks(span.startBeat, ticksPerQuarter);
    const duration = beatNumberToTicks(span.durationBeats, ticksPerQuarter);
    diagnostics.push(...start.diagnostics, ...duration.diagnostics);
    const mappedChannel = mapping.channel ?? channel;
    events.push({
      kind: "noteOn",
      tick: start.ticks,
      channel: mappedChannel,
      pitch: mapping.noteNumber,
      velocity: span.velocity,
      sourceNoteId: span.sourceNoteId,
    });
    events.push({
      kind: "noteOff",
      tick: start.ticks + duration.ticks,
      channel: mappedChannel,
      pitch: mapping.noteNumber,
      velocity: 0,
      sourceNoteId: span.sourceNoteId,
    });
  }
  return events;
}

export function projectStandardMidiExport(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest
): ExportProjectionResult<StandardMidiExportProjection> {
  const diagnostics: ExportDiagnostic[] = [];
  const midiOptions = request.options.midi ?? {
    interpretationMode: "notationAccurate" as const,
    trackPolicy: "partDefinition" as const,
    reservePercussionChannel: false,
  };

  const portableProfile = resolvePortableMappingProfile(
    midiOptions.portableMappingProfileId
  );
  if (
    midiOptions.reservePercussionChannel &&
    !midiOptions.portableMappingProfileId
  ) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_PORTABLE_MAPPING_REQUIRED,
        "warning",
        "Percussion channel reservation requested without explicit portable mapping profile",
        []
      )
    );
  }

  const beatValues = snapshot.notation.notes.flatMap((note) => [
    note.time,
    note.duration,
  ]);
  const rationals = beatValues
    .map((value) => beatsToRational(value))
    .filter((value): value is NonNullable<ReturnType<typeof beatsToRational>> => value !== null);
  const ppqPlan = computePpqFromRationals(rationals);
  diagnostics.push(...ppqPlan.diagnostics);
  if (ppqPlan.diagnostics.some((d) => d.severity === "error")) {
    return { projection: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const ticksPerQuarter = ppqPlan.ticksPerQuarter;
  const tempoEvents = buildTempoMetaEvents(snapshot, ticksPerQuarter);
  const timeSignatureEvents = buildTimeSignatureMetaEvents(
    snapshot,
    ticksPerQuarter
  );
  const keySignatureEvents = buildKeySignatureMetaEvents(
    snapshot,
    ticksPerQuarter
  );

  const buckets = trackBucketsFromPolicy(
    snapshot,
    midiOptions.trackPolicy ?? "partDefinition"
  ).filter((bucket) => bucket.notes.length > 0);

  const allocator = new DeterministicChannelAllocator(
    midiOptions.reservePercussionChannel ?? false
  );
  const tracks: MidiExportTrackProjection[] = [];
  const interpretedCache =
    midiOptions.interpretationMode === "performanceInterpreted"
      ? buildPerformanceInterpretedEvents({
          snapshot,
          ticksPerQuarter,
          channel: 0,
        })
      : null;
  if (interpretedCache) {
    diagnostics.push(...interpretedCache.diagnostics);
  }

  for (const bucket of buckets) {
    const allocation = allocator.allocate({
      trackId: bucket.id,
      isPercussion: bucket.isPercussion,
      reservePercussionChannel: midiOptions.reservePercussionChannel ?? false,
      preferredChannel:
        bucket.isPercussion && midiOptions.reservePercussionChannel ? 9 : undefined,
    });
    diagnostics.push(...allocation.diagnostics);

    let events: MidiTrackEventProjection[] = [
      { kind: "trackName", tick: 0, name: bucket.name },
    ];

    if (midiOptions.interpretationMode === "performanceInterpreted" && interpretedCache) {
      const bucketNoteIds = new Set(bucket.notes.map((note) => String(note.id)));
      events.push(
        ...interpretedCache.noteEvents
          .filter((event) =>
            event.sourceNoteId ? bucketNoteIds.has(event.sourceNoteId) : false
          )
          .map((event) => ({ ...event, channel: allocation.channel }))
      );
      events.push(
        ...interpretedCache.controlEvents.map((event) => ({
          ...event,
          channel: allocation.channel,
        }))
      );
    } else {
      const spans = buildNotationAccurateSpans({
        notes: bucket.notes,
        notation: snapshot.notation,
        ticksPerQuarter,
      });
      diagnostics.push(...spans.diagnostics);
      const hasPercussionNotes = bucket.notes.some((note) => note.percussionSoundId);
      if (bucket.isPercussion || hasPercussionNotes) {
        events.push(
          ...applyPercussionMapping(
            spans.spans,
            bucket,
            portableProfile,
            allocation.channel,
            ticksPerQuarter,
            diagnostics
          )
        );
      } else {
        const noteEvents = spansToNoteEvents(
          spans.spans,
          allocation.channel,
          ticksPerQuarter
        );
        diagnostics.push(...noteEvents.diagnostics);
        events.push(...noteEvents.events);
      }
    }

    const programMapping =
      portableProfile?.instrumentPrograms?.[
        snapshot.instruments.find((inst) =>
          bucket.sourceInstrumentIds.includes(String(inst.id))
        )?.legacyTrackId ?? ""
      ];
    if (programMapping) {
      events.unshift({
        kind: "programChange",
        tick: 0,
        channel: programMapping.channel ?? allocation.channel,
        program: programMapping.program,
      });
    }

    const endTick = Math.max(
      ...events.map((event) => event.tick),
      beatNumberToTicks(scoreEndBeat(snapshot), ticksPerQuarter).ticks
    );
    events.push({ kind: "endOfTrack", tick: endTick });
    events = sortMidiTrackEvents(events);

    tracks.push({
      id: bucket.id,
      name: bucket.name,
      channel: allocation.channel,
      isPercussion: bucket.isPercussion,
      sourcePartDefinitionId: bucket.sourcePartDefinitionId,
      sourceInstrumentIds: bucket.sourceInstrumentIds,
      events,
    });
  }

  diagnostics.push(...allocator.getDiagnostics());

  const projection: StandardMidiExportProjection = Object.freeze({
    format: 1,
    ticksPerQuarter,
    conductorTrack: Object.freeze({ events: Object.freeze([]) }),
    tracks: Object.freeze(tracks),
    tempoEvents: Object.freeze(tempoEvents),
    timeSignatureEvents: Object.freeze(timeSignatureEvents),
    keySignatureEvents: Object.freeze(keySignatureEvents),
    diagnostics: Object.freeze(sortExportDiagnostics(diagnostics)),
  });

  return { projection, diagnostics: sortExportDiagnostics(diagnostics) };
}

export const standardMidiExportProjector = {
  project: projectStandardMidiExport,
};
