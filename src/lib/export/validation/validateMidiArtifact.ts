/**
 * Phase 7.8 — MIDI artifact structural validation and round-trip comparison.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { parseStandardMidi } from "@/lib/export/midi/parseStandardMidi";
import type { StandardMidiExportProjection } from "@/lib/export/midi/types";
import { validationCheck } from "./checks";
import type { ExportRoundTripReport, ExportValidationCheck } from "./types";

function metaTempoBpm(data: Uint8Array): number | undefined {
  if (data.length < 3) return undefined;
  const usq = (data[0]! << 16) | (data[1]! << 8) | data[2]!;
  return usq > 0 ? Math.round(60_000_000 / usq) : undefined;
}

export function validateMidiStructural(bytes: Uint8Array): {
  readonly checks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const checks: ExportValidationCheck[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  let parsed;
  try {
    parsed = parseStandardMidi(bytes);
  } catch (error) {
    checks.push(
      validationCheck({
        id: "midi.parse",
        name: "SMF parser",
        passed: false,
        message: error instanceof Error ? error.message : "Parse failed",
      })
    );
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_PARSE_FAILED,
        "error",
        "MIDI parse failed",
        []
      )
    );
    return { checks, diagnostics };
  }

  checks.push(
    validationCheck({
      id: "midi.header",
      name: "Header chunk",
      passed: parsed.format === 1,
      message: `MIDI format ${parsed.format}`,
    })
  );
  checks.push(
    validationCheck({
      id: "midi.ppq",
      name: "PPQ",
      passed: parsed.ticksPerQuarter > 0,
      message: `PPQ ${parsed.ticksPerQuarter}`,
    })
  );
  checks.push(
    validationCheck({
      id: "midi.trackCount",
      name: "Track chunks",
      passed: parsed.trackCount === parsed.tracks.length,
      message: `${parsed.tracks.length} tracks`,
    })
  );

  for (let trackIndex = 0; trackIndex < parsed.tracks.length; trackIndex += 1) {
    const track = parsed.tracks[trackIndex]!;
    let previousTick = -1;
    const activeNotes = new Map<string, number>();
    let hasEndOfTrack = false;

    for (const event of track.events) {
      if (event.tick < 0) {
        checks.push(
          validationCheck({
            id: `midi.delta.${trackIndex}`,
            name: "Non-negative delta times",
            passed: false,
            message: "Negative tick encountered",
            entityIds: [String(trackIndex)],
          })
        );
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.MIDI_DELTA_TIME_INVALID,
            "error",
            "Negative MIDI tick",
            [String(trackIndex)]
          )
        );
      }
      if (event.tick < previousTick) {
        checks.push(
          validationCheck({
            id: `midi.order.${trackIndex}`,
            name: "Event ordering",
            passed: false,
            message: "Out-of-order MIDI events",
            entityIds: [String(trackIndex)],
          })
        );
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.MIDI_EVENT_ORDER_INVALID,
            "error",
            "Out-of-order MIDI events",
            [String(trackIndex)]
          )
        );
      }
      previousTick = event.tick;

      if (event.kind === "meta" && event.type === 0x2f) {
        hasEndOfTrack = true;
      }
      if (event.kind === "noteOn") {
        if (event.channel < 0 || event.channel > 15) {
          checks.push(
            validationCheck({
              id: `midi.channel.${trackIndex}`,
              name: "Channel validity",
              passed: false,
              message: "Invalid MIDI channel",
              entityIds: [String(trackIndex), String(event.channel)],
            })
          );
        }
        const key = `${event.channel}:${event.pitch}`;
        if (event.velocity === 0) {
          activeNotes.delete(key);
        } else {
          activeNotes.set(key, (activeNotes.get(key) ?? 0) + 1);
        }
      }
      if (event.kind === "noteOff") {
        const key = `${event.channel}:${event.pitch}`;
        const count = activeNotes.get(key) ?? 0;
        if (count <= 1) activeNotes.delete(key);
        else activeNotes.set(key, count - 1);
      }
    }

    checks.push(
      validationCheck({
        id: `midi.endOfTrack.${trackIndex}`,
        name: "End-of-track",
        passed: hasEndOfTrack,
        message: hasEndOfTrack ? "End-of-track present" : "Missing end-of-track",
        entityIds: [String(trackIndex)],
      })
    );
    checks.push(
      validationCheck({
        id: `midi.stuckNotes.${trackIndex}`,
        name: "Note-on/off balance",
        passed: activeNotes.size === 0,
        message:
          activeNotes.size === 0
            ? "No stuck notes"
            : `Stuck notes detected: ${activeNotes.size}`,
        entityIds: [String(trackIndex)],
        severity: activeNotes.size === 0 ? "info" : "error",
      })
    );
  }

  return { checks, diagnostics };
}

type MidiNoteEvent = {
  readonly kind: "noteOn" | "noteOff";
  readonly tick: number;
  readonly channel: number;
  readonly pitch: number;
  readonly velocity?: number;
};

function projectionNoteEvents(
  projection: StandardMidiExportProjection
): MidiNoteEvent[] {
  const events: MidiNoteEvent[] = [];
  for (const track of projection.tracks) {
    for (const event of track.events) {
      if (event.kind === "noteOn" || event.kind === "noteOff") {
        events.push({
          kind: event.kind,
          tick: event.tick,
          channel: event.channel,
          pitch: event.pitch,
          velocity: event.velocity,
        });
      }
    }
  }
  return events.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    return `${a.kind}:${a.channel}:${a.pitch}`.localeCompare(
      `${b.kind}:${b.channel}:${b.pitch}`
    );
  });
}

function parsedNoteEvents(parsed: ReturnType<typeof parseStandardMidi>): MidiNoteEvent[] {
  const events: MidiNoteEvent[] = [];
  for (const track of parsed.tracks) {
    for (const event of track.events) {
      if (event.kind === "noteOn" || event.kind === "noteOff") {
        events.push(event);
      }
    }
  }
  return events.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    return `${a.kind}:${a.channel}:${a.pitch}`.localeCompare(
      `${b.kind}:${b.channel}:${b.pitch}`
    );
  });
}

export function compareMidiRoundTrip(input: {
  projection: StandardMidiExportProjection;
  bytes: Uint8Array;
}): ExportRoundTripReport {
  const checks: ExportValidationCheck[] = [];
  const parsed = parseStandardMidi(input.bytes);

  if (parsed.ticksPerQuarter !== input.projection.ticksPerQuarter) {
    checks.push(
      validationCheck({
        id: "midi.roundTrip.ppq",
        name: "PPQ round-trip",
        passed: false,
        message: "PPQ mismatch",
      })
    );
  }

  const expectedNotes = projectionNoteEvents(input.projection);
  const actualNotes = parsedNoteEvents(parsed);
  if (expectedNotes.length !== actualNotes.length) {
    checks.push(
      validationCheck({
        id: "midi.roundTrip.noteCount",
        name: "Note event count",
        passed: false,
        message: `Expected ${expectedNotes.length} note events, parsed ${actualNotes.length}`,
      })
    );
  } else {
    for (let i = 0; i < expectedNotes.length; i += 1) {
      const expected = expectedNotes[i]!;
      const actual = actualNotes[i]!;
      if (
        expected.kind !== actual.kind ||
        expected.tick !== actual.tick ||
        expected.channel !== actual.channel ||
        expected.pitch !== actual.pitch
      ) {
        checks.push(
          validationCheck({
            id: `midi.roundTrip.note.${i}`,
            name: "Note event semantics",
            passed: false,
            message: "Note event mismatch",
            entityIds: [String(i)],
          })
        );
        break;
      }
    }
  }

  const parsedTempo = parsed.tracks
    .flatMap((track) => track.events)
    .find((event) => event.kind === "meta" && event.type === 0x51);
  const expectedTempo = input.projection.tempoEvents[0];
  if (expectedTempo && parsedTempo?.kind === "meta") {
    const bpm = metaTempoBpm(parsedTempo.data);
    const tempoOk =
      bpm !== undefined &&
      Math.abs(bpm - (expectedTempo.bpm ?? 120)) <= 1;
    checks.push(
      validationCheck({
        id: "midi.roundTrip.tempo",
        name: "Tempo consistency",
        passed: tempoOk,
        message: tempoOk ? "Tempo matches projection" : "Tempo mismatch",
      })
    );
  }

  const sameTickGroups = new Map<number, string[]>();
  for (const track of parsed.tracks) {
    for (const event of track.events) {
      const key = event.tick;
      const list = sameTickGroups.get(key) ?? [];
      list.push(`${event.kind}:${event.tick}`);
      sameTickGroups.set(key, list);
    }
  }
  const orderingStable = [...sameTickGroups.entries()].every(([, list]) => {
    const sorted = [...list].sort();
    return list.join("|") === sorted.join("|");
  });
  checks.push(
    validationCheck({
      id: "midi.roundTrip.sameTickOrdering",
      name: "Same-tick ordering",
      passed: orderingStable,
      message: orderingStable
        ? "Same-tick event ordering is stable"
        : "Same-tick ordering is unstable",
      severity: orderingStable ? "info" : "warning",
    })
  );

  if (checks.length === 0 || checks.every((check) => check.passed)) {
    checks.push(
      validationCheck({
        id: "midi.roundTrip.semantics",
        name: "Semantic round-trip",
        passed: true,
        message: "Exported MIDI matches supported projection subset",
      })
    );
  }

  return Object.freeze({
    status: checks.some((check) => !check.passed && check.severity === "error")
      ? "mismatch"
      : checks.some((check) => !check.passed)
        ? "warnings"
        : "matched",
    checks: Object.freeze(checks),
    capabilityDowngrades: Object.freeze([]),
  });
}

export function validateMidiArtifact(input: {
  bytes: Uint8Array;
  projection?: StandardMidiExportProjection;
}): {
  readonly structuralChecks: readonly ExportValidationCheck[];
  readonly semanticChecks: readonly ExportValidationCheck[];
  readonly roundTrip?: ExportRoundTripReport;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const structural = validateMidiStructural(input.bytes);
  const roundTrip = input.projection
    ? compareMidiRoundTrip({ projection: input.projection, bytes: input.bytes })
    : undefined;
  return {
    structuralChecks: structural.checks,
    semanticChecks: Object.freeze([]),
    roundTrip,
    diagnostics: sortExportDiagnostics(structural.diagnostics),
  };
}
