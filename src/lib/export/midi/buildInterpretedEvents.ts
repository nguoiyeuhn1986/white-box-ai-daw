/**
 * Phase 7.3 — Performance-interpreted MIDI event derivation.
 */

import {
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  createDefaultInterpretationProfile,
} from "@/lib/playback";
import { canonicalPitchToMidi } from "@/lib/fullScoreGeneration/registerPitchMath";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing/timelineRemap";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import { buildPlaybackInputFromExportSnapshot } from "./adaptPlaybackInput";
import { beatNumberToTicks } from "./ppq";
import type {
  MidiControlChangeProjection,
  MidiNoteEventProjection,
} from "./types";
import type {
  InterpretedNoteParameters,
  InterpretedArpeggioParams,
  InterpretedTremoloParams,
} from "@/lib/playback/interpretationTypes";
import { MAX_TREMOLO_PULSES } from "@/lib/playback/schedulerPolicy";

export type InterpretedMidiEvents = {
  readonly noteEvents: readonly MidiNoteEventProjection[];
  readonly controlEvents: readonly MidiControlChangeProjection[];
  readonly diagnostics: readonly ExportDiagnostic[];
};

function rationalToBeat(offset: {
  numerator: number;
  denominator: number;
}): number {
  return offset.numerator / offset.denominator;
}

function rationalBeatToTicks(
  offset: { numerator: number; denominator: number },
  ticksPerQuarter: number
): number {
  return beatNumberToTicks(
    offset.numerator / offset.denominator,
    ticksPerQuarter
  ).ticks;
}

function appendNotePair(
  events: MidiNoteEventProjection[],
  input: {
    tick: number;
    durationTicks: number;
    channel: number;
    pitch: number;
    velocity: number;
    sourceNoteId: string;
  }
): void {
  events.push({
    kind: "noteOn",
    tick: input.tick,
    channel: input.channel,
    pitch: input.pitch,
    velocity: input.velocity,
    sourceNoteId: input.sourceNoteId,
  });
  events.push({
    kind: "noteOff",
    tick: input.tick + input.durationTicks,
    channel: input.channel,
    pitch: input.pitch,
    velocity: 0,
    sourceNoteId: input.sourceNoteId,
  });
}

function expandTremoloNoteEvents(input: {
  note: InterpretedNoteParameters;
  tremolo: InterpretedTremoloParams;
  startTick: number;
  durationTicks: number;
  channel: number;
  pitch: number;
  velocity: number;
  ticksPerQuarter: number;
}): MidiNoteEventProjection[] {
  const events: MidiNoteEventProjection[] = [];
  const gateBeats =
    input.note.performedDuration.numerator / input.note.performedDuration.denominator;
  const gateSeconds = gateBeats * (60 / 120);
  if (gateSeconds <= 0 || input.tremolo.rateHz <= 0) {
    return events;
  }
  const intervalSeconds = 1 / (2 * input.tremolo.rateHz);
  const maxByDuration = Math.floor(gateSeconds / intervalSeconds);
  const maxPulses = Math.min(
    MAX_TREMOLO_PULSES,
    input.tremolo.strokes > 0 ? input.tremolo.strokes : maxByDuration,
    maxByDuration
  );
  const intervalTicks = beatNumberToTicks(
    intervalSeconds * (120 / 60),
    input.ticksPerQuarter
  ).ticks;
  appendNotePair(events, {
    tick: input.startTick,
    durationTicks: input.durationTicks,
    channel: input.channel,
    pitch: input.pitch,
    velocity: input.velocity,
    sourceNoteId: String(input.note.sourceNoteId),
  });
  for (let pulse = 1; pulse <= maxPulses; pulse += 1) {
    const pulseTick = input.startTick + pulse * intervalTicks;
    if (pulseTick >= input.startTick + input.durationTicks) break;
    events.push({
      kind: "noteOff",
      tick: pulseTick,
      channel: input.channel,
      pitch: input.pitch,
      velocity: 0,
      sourceNoteId: String(input.note.sourceNoteId),
    });
    if (pulseTick < input.startTick + input.durationTicks) {
      events.push({
        kind: "noteOn",
        tick: pulseTick,
        channel: input.channel,
        pitch: input.pitch,
        velocity: input.velocity,
        sourceNoteId: String(input.note.sourceNoteId),
      });
    }
  }
  return events;
}

function applyArpeggioOffsets(input: {
  note: InterpretedNoteParameters;
  arpeggio: InterpretedArpeggioParams;
  startTick: number;
  durationTicks: number;
  channel: number;
  pitch: number;
  velocity: number;
  ticksPerQuarter: number;
}): MidiNoteEventProjection[] {
  const events: MidiNoteEventProjection[] = [];
  const offsets = [...input.arpeggio.attackOffsetsMs].sort((a, b) => a - b);
  const beatOffsetTicks = (ms: number) =>
    beatNumberToTicks((ms / 1000) * (120 / 60), input.ticksPerQuarter).ticks;
  for (const offsetMs of offsets) {
    const tick = input.startTick + beatOffsetTicks(offsetMs);
    if (tick >= input.startTick + input.durationTicks) continue;
    appendNotePair(events, {
      tick,
      durationTicks: input.startTick + input.durationTicks - tick,
      channel: input.channel,
      pitch: input.pitch,
      velocity: input.velocity,
      sourceNoteId: String(input.note.sourceNoteId),
    });
  }
  if (events.length === 0) {
    appendNotePair(events, {
      tick: input.startTick,
      durationTicks: input.durationTicks,
      channel: input.channel,
      pitch: input.pitch,
      velocity: input.velocity,
      sourceNoteId: String(input.note.sourceNoteId),
    });
  }
  return events;
}

export function buildPerformanceInterpretedEvents(input: {
  snapshot: CanonicalExportSnapshot;
  ticksPerQuarter: number;
  channel: number;
}): InterpretedMidiEvents {
  const diagnostics: ExportDiagnostic[] = [];
  const playbackInput = buildPlaybackInputFromExportSnapshot(input.snapshot);
  const projection = buildPlaybackProjection(playbackInput);
  const meterMap = buildEffectiveMeterMap(
    playbackInput.snapshot.timeline,
    playbackInput.scoreEvents,
    playbackInput.fallbackTimeSignature ?? "4/4"
  );
  const topologyBuilt = buildTimelineDurationTopology({
    timeline: playbackInput.snapshot.timeline,
    meterMap,
    defaultTimeSignature: { numerator: 4, denominator: 4 },
  });
  const topology = topologyBuilt.topology;
  if (!topology) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_SERIALIZATION_FAILED,
        "error",
        "Failed to build timeline topology for interpreted MIDI export",
        []
      )
    );
    return { noteEvents: [], controlEvents: [], diagnostics };
  }

  const interpretation = buildPlaybackInterpretation({
    projection,
    profile: createDefaultInterpretationProfile(),
    topology,
    measureOrder: input.snapshot.measures.map((m) => m.id),
    expressiveMarks: input.snapshot.notation.expressiveMarks,
    performanceMarks: input.snapshot.notation.performanceMarks,
    tieState: input.snapshot.notation.ties,
    slurState: input.snapshot.notation.slurs,
    tupletState: input.snapshot.notation.tuplets,
    divisiStructures: input.snapshot.orchestralSemantics.divisiStructures,
  });

  const noteEvents: MidiNoteEventProjection[] = [];
  for (const note of interpretation.events) {
    const startBeat = rationalToBeat(note.startOffset);
    const durationBeat = rationalToBeat(note.performedDuration);
    const start = beatNumberToTicks(startBeat, input.ticksPerQuarter);
    const duration = beatNumberToTicks(durationBeat, input.ticksPerQuarter);
    diagnostics.push(...start.diagnostics, ...duration.diagnostics);
    const pitch = canonicalPitchToMidi(note.soundingPitch);
    if (pitch < 0 || pitch > 127) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_PITCH_OUT_OF_RANGE,
          "error",
          `Interpreted pitch out of MIDI range for note ${String(note.sourceNoteId)}`,
          [String(note.sourceNoteId)]
        )
      );
      continue;
    }
    if (note.tiedFromPrevious) continue;
    const velocity = Math.max(
      1,
      Math.min(127, Math.round(note.velocity * note.expression))
    );
    if (note.tremolo) {
      noteEvents.push(
        ...expandTremoloNoteEvents({
          note,
          tremolo: note.tremolo,
          startTick: start.ticks,
          durationTicks: duration.ticks,
          channel: input.channel,
          pitch,
          velocity,
          ticksPerQuarter: input.ticksPerQuarter,
        })
      );
      continue;
    }
    if (note.arpeggio) {
      noteEvents.push(
        ...applyArpeggioOffsets({
          note,
          arpeggio: note.arpeggio,
          startTick: start.ticks,
          durationTicks: duration.ticks,
          channel: input.channel,
          pitch,
          velocity,
          ticksPerQuarter: input.ticksPerQuarter,
        })
      );
      continue;
    }
    noteEvents.push({
      kind: "noteOn",
      tick: start.ticks,
      channel: input.channel,
      pitch,
      velocity,
      sourceNoteId: String(note.sourceNoteId),
    });
    noteEvents.push({
      kind: "noteOff",
      tick: start.ticks + duration.ticks,
      channel: input.channel,
      pitch,
      velocity: 0,
      sourceNoteId: String(note.sourceNoteId),
    });
  }

  const controlEvents: MidiControlChangeProjection[] = [];
  for (const control of projection.controlEvents) {
    if (control.controlKind === "pedal") {
      const tick = rationalBeatToTicks(control.startOffset, input.ticksPerQuarter);
      controlEvents.push({
        kind: "controlChange",
        tick,
        channel: input.channel,
        controller: 64,
        value: 127,
      });
      const endTick = rationalBeatToTicks(control.endOffset, input.ticksPerQuarter);
      controlEvents.push({
        kind: "controlChange",
        tick: endTick,
        channel: input.channel,
        controller: 64,
        value: 0,
      });
    }
    if (control.controlKind === "hairpin") {
      const tick = rationalBeatToTicks(control.startOffset, input.ticksPerQuarter);
      controlEvents.push({
        kind: "controlChange",
        tick,
        channel: input.channel,
        controller: 11,
        value: control.kind === "crescendo" ? 96 : 32,
      });
      const endTick = rationalBeatToTicks(control.endOffset, input.ticksPerQuarter);
      controlEvents.push({
        kind: "controlChange",
        tick: endTick,
        channel: input.channel,
        controller: 11,
        value: control.kind === "crescendo" ? 127 : 16,
      });
    }
  }

  return {
    noteEvents: Object.freeze(noteEvents),
    controlEvents: Object.freeze(controlEvents),
    diagnostics: Object.freeze(diagnostics),
  };
}
