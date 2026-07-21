/**
 * Phase 7.2 — Project canonical export snapshots into semantic MusicXML values.
 */

import type { CanonicalExportSnapshot, ScoreExportRequest } from "@/lib/export/types";
import type { ExportProjectionResult } from "@/lib/export/types";
import type { ExportNoteSnapshot, ExportPartDefinitionSnapshot } from "@/lib/export/types";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import {
  legacyGlobalMeasureBeats,
  legacyMeasureBeats,
  parseLegacyTimeSignature,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  addRational,
  compareRational,
  subtractRational,
} from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import {
  getEffectiveClefAt,
  getEffectiveKeyAt,
  getEffectiveTempoAt,
  getEffectiveTimeSignatureAt,
} from "@/lib/scoreEvents";
import { MUSICXML_VERSION } from "./xml/constants";
import {
  beatsToRational,
  collectBeatRationalsFromNumbers,
  computeDivisionsFromRationals,
  encodeBeatDuration,
} from "./duration";
import { percussionPitchProjection } from "./percussion";
import {
  clefToMusicXml,
  keyToFifths,
  pitchProjectionFromSpelling,
  resolveExportPitch,
  transposeProjectionFromTransposition,
} from "./pitch";
import type {
  MusicXmlAttributesProjection,
  MusicXmlDirectionProjection,
  MusicXmlExportProjection,
  MusicXmlMeasureProjection,
  MusicXmlNoteProjection,
  MusicXmlPartProjection,
  MusicXmlScorePartProjection,
} from "./types";

type MeasureGridEntry = {
  readonly measureId: string;
  readonly order: number;
  readonly implicit: boolean;
  readonly startBeat: number;
  readonly beatsPerMeasure: number;
};

function stablePartId(index: number): string {
  return `P${index + 1}`;
}

function buildMeasureGrid(snapshot: CanonicalExportSnapshot): MeasureGridEntry[] {
  const meterMap = buildEffectiveMeterMap(
    { measures: snapshot.measures.map((m) => ({ ...m, id: m.id })) },
    snapshot.scoreEvents,
    snapshot.metadata.timeSignature
  );
  let cumulative = 0;
  return snapshot.measures.map((measure) => {
    const ts =
      meterMap.get(measure.id) ??
      parseLegacyTimeSignature(snapshot.metadata.timeSignature);
    const beatsPerMeasure = legacyMeasureBeats(ts);
    const entry: MeasureGridEntry = {
      measureId: String(measure.id),
      order: measure.order,
      implicit: measure.implicit,
      startBeat: cumulative,
      beatsPerMeasure,
    };
    cumulative += beatsPerMeasure;
    return entry;
  });
}

function locateBeatPosition(
  beatTime: number,
  grid: readonly MeasureGridEntry[]
): { measure: MeasureGridEntry; offsetBeats: number } | null {
  for (const measure of grid) {
    const end = measure.startBeat + measure.beatsPerMeasure;
    if (beatTime >= measure.startBeat && beatTime < end - 1e-9) {
      return { measure, offsetBeats: beatTime - measure.startBeat };
    }
  }
  const last = grid[grid.length - 1];
  if (!last) return null;
  return {
    measure: last,
    offsetBeats: Math.max(0, beatTime - last.startBeat),
  };
}

function instrumentTransposition(
  snapshot: CanonicalExportSnapshot,
  instrumentId: string
) {
  const instrument = snapshot.instruments.find(
    (inst) => String(inst.id) === String(instrumentId)
  );
  const policy = snapshot.orchestralSemantics.instrumentTranspositionPolicies?.find(
    (record) => String(record.instrumentId) === String(instrumentId)
  );
  return { instrument, policy };
}

function staffNumberForNote(
  snapshot: CanonicalExportSnapshot,
  note: ExportNoteSnapshot
): number {
  const assignment = snapshot.notation.noteRouting.assignments[String(note.id)];
  if (assignment) {
    const staves = snapshot.orchestralSemantics.staves
      .filter((s) => String(s.instrumentId) === String(note.instrumentId))
      .sort((a, b) => a.staffIndex - b.staffIndex);
    const index = staves.findIndex((s) => String(s.id) === String(assignment.staffId));
    if (index >= 0) return index + 1;
  }
  return 1;
}

function voiceNumberForNote(
  snapshot: CanonicalExportSnapshot,
  note: ExportNoteSnapshot
): number {
  const assignment = snapshot.notation.noteRouting.assignments[String(note.id)];
  if (assignment?.voiceId) {
    const match = String(assignment.voiceId).match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  return 1;
}

function buildScorePartList(
  snapshot: CanonicalExportSnapshot,
  parts: readonly ExportPartDefinitionSnapshot[]
): MusicXmlScorePartProjection[] {
  return parts.map((part, index) => {
    const partId = stablePartId(index);
    const policyRecord = snapshot.orchestralSemantics.instrumentTranspositionPolicies?.find(
      (p) => part.instrumentIds.some((id) => String(id) === String(p.instrumentId))
    );
    const transposeProjection = transposeProjectionFromTransposition(
      undefined,
      policyRecord
    );

    return {
      id: partId,
      partName: part.name,
      partAbbreviation: part.shortName,
      scoreInstruments: part.instrumentIds.map((instrumentId, instIndex) => ({
        id: `${partId}-I${instIndex + 1}`,
        instrumentName:
          snapshot.instruments.find((i) => String(i.id) === String(instrumentId))
            ?.displayName ?? String(instrumentId),
      })),
      midiInstruments: [
        {
          id: `${partId}-M1`,
          name: part.name,
        },
      ],
      ...(transposeProjection ? { transpose: transposeProjection } : {}),
      sourcePartDefinitionId: String(part.id),
      sourceInstrumentIds: part.instrumentIds.map(String),
    };
  });
}

function relationMaps(snapshot: CanonicalExportSnapshot) {
  const tieStart = new Map<string, "start">();
  const tieStop = new Map<string, "stop">();
  for (const tie of Object.values(snapshot.notation.ties?.ties ?? {})) {
    tieStart.set(String(tie.fromNoteId), "start");
    tieStop.set(String(tie.toNoteId), "stop");
  }

  const slurStart = new Set<string>();
  const slurStop = new Set<string>();
  for (const slur of Object.values(snapshot.notation.slurs?.slurs ?? {})) {
    slurStart.add(String(slur.startNoteId));
    slurStop.add(String(slur.endNoteId));
  }

  const tupletNotes = new Map<
    string,
    { actualNotes: number; normalNotes: number; isFirst: boolean; isLast: boolean }
  >();
  for (const tuplet of Object.values(snapshot.notation.tuplets?.tuplets ?? {})) {
    const ids = tuplet.noteIds.map(String);
    ids.forEach((id, index) => {
      tupletNotes.set(id, {
        actualNotes: tuplet.actualNotes,
        normalNotes: tuplet.normalNotes,
        isFirst: index === 0,
        isLast: index === ids.length - 1,
      });
    });
  }

  const beamMap = new Map<string, { number: number; type: "begin" | "continue" | "end" }[]>();
  for (const override of Object.values(snapshot.notation.beamOverrides?.overrides ?? {})) {
    if (override.mode !== "beam") continue;
    const ids = override.noteIds.map(String);
    ids.forEach((id, index) => {
      const beams = beamMap.get(id) ?? [];
      beams.push({
        number: 1,
        type: index === 0 ? "begin" : index === ids.length - 1 ? "end" : "continue",
      });
      beamMap.set(id, beams);
    });
  }
  for (const group of Object.values(snapshot.notation.crossStaffBeams?.groups ?? {})) {
    const ids = group.noteIds.map(String);
    ids.forEach((id, index) => {
      const beams = beamMap.get(id) ?? [];
      beams.push({
        number: 1,
        type: index === 0 ? "begin" : index === ids.length - 1 ? "end" : "continue",
      });
      beamMap.set(id, beams);
    });
  }

  return { tieStart, tieStop, slurStart, slurStop, tupletNotes, beamMap };
}

function articulationForNote(snapshot: CanonicalExportSnapshot, noteId: string) {
  const marks = snapshot.notation.expressiveMarks?.articulations ?? {};
  return Object.values(marks).filter((mark) => {
    if (mark.target.type === "note") return String(mark.target.noteId) === noteId;
    return mark.target.noteIds.some((id) => String(id) === noteId);
  });
}

function buildAttributesForMeasure(
  snapshot: CanonicalExportSnapshot,
  measureOrder: number,
  divisions: number,
  part: ExportPartDefinitionSnapshot,
  previousDivisions?: number
): MusicXmlAttributesProjection | undefined {
  const stavesForPart = snapshot.orchestralSemantics.staves.filter((staff) =>
    part.instrumentIds.some((id) => String(id) === String(staff.instrumentId))
  );
  const staffCount = Math.max(1, stavesForPart.length);
  const keyEvent = getEffectiveKeyAt(
    snapshot.scoreEvents,
    measureOrder,
    0,
    snapshot.metadata.globalKey
  );
  const meterEvent = getEffectiveTimeSignatureAt(
    snapshot.scoreEvents,
    measureOrder,
    0,
    snapshot.metadata.timeSignature
  );
  const clefs = stavesForPart
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((staff, index) => {
      const clefEvent = getEffectiveClefAt(
        snapshot.scoreEvents,
        measureOrder,
        0,
        staff.defaultClef ?? "treble",
        String(staff.id)
      );
      const mapped = clefToMusicXml(clefEvent.clef);
      return {
        number: staffCount > 1 ? index + 1 : undefined,
        sign: mapped.sign,
        line: mapped.line,
      };
    });

  const attrs: {
    divisions?: number;
    key?: { fifths: number; mode?: string };
    time?: { beats: number; beatType: number; symbol?: string };
    staves?: number;
    clefs?: {
      number?: number;
      sign: string;
      line?: number;
    }[];
    transpose?: MusicXmlAttributesProjection["transpose"];
  } = {};
  if (measureOrder === 0 || previousDivisions !== divisions) {
    attrs.divisions = divisions;
  }
  if (measureOrder === 0) {
    attrs.key = {
      fifths: keyEvent.fifths ?? keyToFifths(keyEvent.key),
      mode: keyEvent.mode,
    };
    attrs.time = {
      beats: meterEvent.numerator,
      beatType: meterEvent.denominator,
    };
    if (staffCount > 1) attrs.staves = staffCount;
    if (clefs.length > 0) attrs.clefs = clefs;
  }
  return Object.keys(attrs).length > 0 ? (attrs as MusicXmlAttributesProjection) : undefined;
}

function buildDirectionsForMeasure(
  snapshot: CanonicalExportSnapshot,
  measureOrder: number,
  part: ExportPartDefinitionSnapshot
): MusicXmlDirectionProjection[] {
  const directions: MusicXmlDirectionProjection[] = [];
  if (measureOrder === 0) {
    const tempo = getEffectiveTempoAt(
      snapshot.scoreEvents,
      0,
      0,
      snapshot.metadata.globalTempo
    );
    if (typeof tempo.bpm === "number") {
      directions.push({
        placement: tempo.placement === "below" ? "below" : "above",
        soundTempo: tempo.bpm,
        metronome: {
          beatUnit: tempo.beatUnit ?? "quarter",
          perMinute: tempo.bpm,
          dotted: tempo.dotted,
        },
        ...(tempo.text ? { words: tempo.text } : {}),
      });
    } else if (tempo.text) {
      directions.push({ words: tempo.text });
    }
  }

  for (const change of snapshot.orchestralSemantics.instrumentChanges ?? []) {
    if (!part.instrumentIds.some((id) => String(id) === String(change.projectInstrumentId))) {
      continue;
    }
    const measure = snapshot.measures.find(
      (m) => String(m.id) === String(change.measureId)
    );
    if (!measure || measure.order !== measureOrder) continue;
    const label =
      change.displayPolicy?.label ?? change.displayText ?? "instrument change";
    directions.push({ sectionText: label, words: label });
  }

  for (const divisi of snapshot.orchestralSemantics.divisiStructures ?? []) {
    if (!part.instrumentIds.some((id) => String(id) === String(divisi.instrumentId))) {
      continue;
    }
    const measure = snapshot.measures.find(
      (m) => String(m.id) === String(divisi.start.measureId)
    );
    if (!measure || measure.order !== measureOrder) continue;
    const label = divisi.labels?.[0] ?? divisi.mode;
    directions.push({ sectionText: label, words: label });
  }

  return directions;
}

function buildNoteProjection(
  snapshot: CanonicalExportSnapshot,
  note: ExportNoteSnapshot,
  divisions: number,
  pitchDisplay: "concert" | "written",
  relations: ReturnType<typeof relationMaps>,
  options: { chord?: boolean }
): { note: MusicXmlNoteProjection; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const { instrument, policy } = instrumentTransposition(snapshot, String(note.instrumentId));
  const isPercussion = instrument?.family === "percussion";

  let pitchProjection;
  if (isPercussion) {
    const perc = percussionPitchProjection(
      note.percussionSoundId,
      snapshot.orchestralSemantics.percussionMaps,
      String(note.instrumentId)
    );
    diagnostics.push(...perc.diagnostics);
    pitchProjection = perc.pitch;
  } else {
    const resolved = resolveExportPitch(note.pitch, {
      pitchDisplay,
      policy,
    });
    diagnostics.push(...resolved.diagnostics);
    const spelled = pitchProjectionFromSpelling(resolved.pitch);
    diagnostics.push(...spelled.diagnostics);
    pitchProjection = spelled.pitch;
  }

  const beatRational = beatsToRational(note.duration) ?? { numerator: 1, denominator: 1 };
  const encoded = encodeBeatDuration(beatRational, divisions);
  diagnostics.push(...encoded.diagnostics);

  const tied: { type: "start" | "stop" }[] = [];
  if (relations.tieStart.has(String(note.id))) tied.push({ type: "start" });
  if (relations.tieStop.has(String(note.id))) tied.push({ type: "stop" });

  const slur: { type: "start" | "stop"; number: number }[] = [];
  if (relations.slurStart.has(String(note.id))) slur.push({ type: "start", number: 1 });
  if (relations.slurStop.has(String(note.id))) slur.push({ type: "stop", number: 1 });

  const articulations = articulationForNote(snapshot, String(note.id)).map((mark) => ({
    kind: mark.kind,
  }));

  const tuplet = relations.tupletNotes.get(String(note.id));
  const beams = relations.beamMap.get(String(note.id));

  const noteProjection: MusicXmlNoteProjection = {
    sourceNoteId: String(note.id),
    ...(options.chord ? { chord: true } : {}),
    voice: voiceNumberForNote(snapshot, note),
    staff: staffNumberForNote(snapshot, note),
    pitch: pitchProjection,
    duration: encoded.durationUnits,
    type: encoded.type,
    ...(beams?.length ? { beams } : {}),
    ...(tied.length ? { tie: tied } : {}),
    ...(tuplet
      ? {
          timeModification: {
            actualNotes: tuplet.actualNotes,
            normalNotes: tuplet.normalNotes,
          },
          notations: {
            tuplet: {
              type: tuplet.isFirst ? "start" : tuplet.isLast ? "stop" : "stop",
              bracket: true,
              showNumber: "actual",
            },
            ...(tied.length ? { tied } : {}),
            ...(slur.length ? { slur } : {}),
            ...(articulations.length ? { articulations } : {}),
          },
        }
      : tied.length || slur.length || articulations.length
        ? {
            notations: {
              ...(tied.length ? { tied } : {}),
              ...(slur.length ? { slur } : {}),
              ...(articulations.length ? { articulations } : {}),
            },
          }
        : {}),
  };

  return { note: noteProjection, diagnostics };
}

function buildDerivedRest(
  durationBeats: Rational,
  divisions: number,
  voice: number,
  staff: number
): MusicXmlNoteProjection {
  const encoded = encodeBeatDuration(durationBeats, divisions);
  return {
    rest: true,
    derivedRest: true,
    voice,
    staff,
    duration: encoded.durationUnits,
    type: encoded.type,
  };
}

function buildPartMeasures(
  snapshot: CanonicalExportSnapshot,
  part: ExportPartDefinitionSnapshot,
  divisions: number,
  pitchDisplay: "concert" | "written",
  relations: ReturnType<typeof relationMaps>
): { measures: MusicXmlMeasureProjection[]; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const grid = buildMeasureGrid(snapshot);
  const allowedInstruments = new Set(part.instrumentIds.map(String));
  const partNotes = snapshot.notation.notes
    .filter((note) => allowedInstruments.has(String(note.instrumentId)))
    .sort((a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id)));

  const notesByMeasure = new Map<string, ExportNoteSnapshot[]>();
  for (const note of partNotes) {
    const located = locateBeatPosition(note.time, grid);
    if (!located) continue;
    const key = located.measure.measureId;
    const bucket = notesByMeasure.get(key) ?? [];
    bucket.push(note);
    notesByMeasure.set(key, bucket);
  }

  let previousDivisions: number | undefined;
  const measures: MusicXmlMeasureProjection[] = snapshot.measures.map((measure) => {
    const measureNotes = (notesByMeasure.get(String(measure.id)) ?? []).sort(
      (a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id))
    );

    const attributes = buildAttributesForMeasure(
      snapshot,
      measure.order,
      divisions,
      part,
      previousDivisions
    );
    if (attributes?.divisions !== undefined) previousDivisions = attributes.divisions;

    const directions = buildDirectionsForMeasure(snapshot, measure.order, part);
    const projectedNotes: MusicXmlNoteProjection[] = [];

    const grouped = new Map<string, ExportNoteSnapshot[]>();
    for (const note of measureNotes) {
      const key = `${note.time}:${voiceNumberForNote(snapshot, note)}`;
      const group = grouped.get(key) ?? [];
      group.push(note);
      grouped.set(key, group);
    }

    const gridEntry = grid.find((g) => g.measureId === String(measure.id));
    const measureBeats = gridEntry?.beatsPerMeasure ?? legacyGlobalMeasureBeats(snapshot.metadata.timeSignature);
    const voiceFill = new Map<string, Rational>();

    for (const [, group] of [...grouped.entries()].sort((a, b) => {
      const timeA = Number(a[0].split(":")[0]);
      const timeB = Number(b[0].split(":")[0]);
      return timeA - timeB;
    })) {
      group.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const first = group[0]!;

      for (let i = 0; i < group.length; i++) {
        const built = buildNoteProjection(
          snapshot,
          group[i]!,
          divisions,
          pitchDisplay,
          relations,
          { chord: i > 0 }
        );
        diagnostics.push(...built.diagnostics);
        projectedNotes.push(built.note);
      }

      const voice = voiceNumberForNote(snapshot, first);
      const staff = staffNumberForNote(snapshot, first);
      const duration = beatsToRational(first.duration) ?? { numerator: 1, denominator: 1 };
      const key = `${voice}:${staff}`;
      const prev = voiceFill.get(key) ?? { numerator: 0, denominator: 1 };
      voiceFill.set(key, addRational(prev, duration));
    }

    for (const [key, filled] of voiceFill.entries()) {
      const measureRational = beatsToRational(measureBeats) ?? {
        numerator: measureBeats,
        denominator: 1,
      };
      const remaining = subtractRational(measureRational, filled);
      if (compareRational(remaining, { numerator: 0, denominator: 1 }) > 0) {
        const [voiceStr, staffStr] = key.split(":");
        projectedNotes.push(
          buildDerivedRest(
            remaining,
            divisions,
            Number(voiceStr),
            Number(staffStr)
          )
        );
      }
    }

    projectedNotes.sort((a, b) => {
      const voiceCmp = (a.voice ?? 1) - (b.voice ?? 1);
      if (voiceCmp !== 0) return voiceCmp;
      return (a.staff ?? 1) - (b.staff ?? 1);
    });

    return {
      number: measure.implicit ? "0" : String(measure.order + 1),
      implicit: measure.implicit || undefined,
      ...(attributes ? { attributes } : {}),
      ...(directions.length ? { directions } : {}),
      notes: projectedNotes,
    };
  });

  return { measures, diagnostics };
}

export function projectMusicXmlExport(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest
): ExportProjectionResult<MusicXmlExportProjection> {
  const diagnostics: ExportDiagnostic[] = [];
  const parts = [...snapshot.parts].sort(
    (a, b) => a.ordering - b.ordering || String(a.id).localeCompare(String(b.id))
  );

  if (parts.length === 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MUSICXML_PART_MAPPING_INVALID,
        "error",
        "No parts resolved for MusicXML export",
        []
      )
    );
    return { projection: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const pitchDisplay = request.options.pitchDisplay ?? "written";
  const beatValues = snapshot.notation.notes.map((n) => n.duration);
  const durationRationals = collectBeatRationalsFromNumbers(beatValues);
  const divisionPlan = computeDivisionsFromRationals(durationRationals);
  diagnostics.push(...divisionPlan.diagnostics);
  if (divisionPlan.diagnostics.some((d) => d.severity === "error")) {
    return { projection: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const relations = relationMaps(snapshot);
  const partList = buildScorePartList(snapshot, parts);
  const projectedParts: MusicXmlPartProjection[] = parts.map((part, index) => {
    const built = buildPartMeasures(
      snapshot,
      part,
      divisionPlan.divisions,
      pitchDisplay,
      relations
    );
    diagnostics.push(...built.diagnostics);
    return {
      id: stablePartId(index),
      measures: built.measures,
    };
  });

  const projection: MusicXmlExportProjection = Object.freeze({
    version: MUSICXML_VERSION,
    work: Object.freeze({
      workTitle: snapshot.metadata.title,
    }),
    identification: Object.freeze({
      title: snapshot.metadata.title,
      composer: snapshot.metadata.composer,
    }),
    partList: Object.freeze(partList),
    parts: Object.freeze(projectedParts),
    diagnostics: Object.freeze(sortExportDiagnostics(diagnostics)),
  });

  return { projection, diagnostics: sortExportDiagnostics(diagnostics) };
}

export const musicXmlExportProjector = {
  project: projectMusicXmlExport,
};
