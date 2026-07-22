/**
 * Phase 7.8 — Cross-format semantic consistency validation.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { MusicXmlExportProjection } from "@/lib/export/musicxml/types";
import type { StandardMidiExportProjection } from "@/lib/export/midi/types";
import type { PdfEngravingProjection } from "@/lib/export/pdf/types";
import type { ScoreExportFormat } from "@/lib/export/types";
import { validationCheck, deriveValidationStatus } from "./checks";
import { normalizeMusicXmlProjection } from "./normalizeMusicXmlProjection";
import { parseMusicXmlSubsetBytes } from "./parseMusicXmlSubset";
import { parseStandardMidi } from "@/lib/export/midi/parseStandardMidi";
import { parsePdf } from "@/lib/export/pdf";
import type {
  CrossFormatValidationInput,
  CrossFormatValidationReport,
  ExportCapabilityDowngrade,
  ExportValidationCheck,
} from "./types";

function measureCountFromMusicXml(bytes: Uint8Array): number {
  const parsed = parseMusicXmlSubsetBytes(bytes);
  return parsed.parts.reduce((sum, part) => sum + part.measures.length, 0);
}

function measureCountFromProjection(projection: MusicXmlExportProjection): number {
  return projection.parts.reduce((sum, part) => sum + part.measures.length, 0);
}

function noteCountFromMusicXml(bytes: Uint8Array): number {
  const parsed = parseMusicXmlSubsetBytes(bytes);
  return parsed.parts.reduce(
    (sum, part) =>
      sum + part.measures.reduce((mSum, measure) => mSum + measure.notes.length, 0),
    0
  );
}

function noteCountFromMidi(bytes: Uint8Array): number {
  const parsed = parseStandardMidi(bytes);
  return parsed.tracks.reduce(
    (sum, track) =>
      sum +
      track.events.filter((event) => event.kind === "noteOn" && event.velocity > 0)
        .length,
    0
  );
}

function noteCountFromMidiProjection(projection: StandardMidiExportProjection): number {
  return projection.tracks.reduce(
    (sum, track) =>
      sum +
      track.events.filter((event) => event.kind === "noteOn" && event.velocity > 0)
        .length,
    0
  );
}

export function validateCrossFormatConsistency(
  input: CrossFormatValidationInput
): CrossFormatValidationReport {
  const checks: ExportValidationCheck[] = [];
  const capabilityDowngrades: ExportCapabilityDowngrade[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  const musicXml = input.artifacts.find((artifact) => artifact.format === "musicxml");
  const midi = input.artifacts.find((artifact) => artifact.format === "midi");
  const pdf = input.artifacts.find((artifact) => artifact.format === "pdf");

  if (input.metadata?.title) {
    const pdfTitle = pdf ? parsePdf(pdf.bytes).title : undefined;
    const titleOk = pdfTitle?.includes(input.metadata.title) ?? true;
    checks.push(
      validationCheck({
        id: "cross.metadata.title",
        name: "Cross-format title",
        passed: titleOk,
        message: titleOk
          ? "Title is consistent across formats"
          : "Title mismatch across formats",
      })
    );
    if (!titleOk) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_CROSS_FORMAT_METADATA_MISMATCH,
          "error",
          "Cross-format title mismatch",
          [input.metadata.title]
        )
      );
    }
  }

  if (musicXml?.projection && midi?.projection) {
    const xmlProjection = musicXml.projection as MusicXmlExportProjection;
    const midiProjection = midi.projection as StandardMidiExportProjection;
    const xmlMeasures = measureCountFromProjection(xmlProjection);
    const midiNotes = noteCountFromMidiProjection(midiProjection);
    const xmlNotes = xmlProjection.parts.reduce(
      (sum, part) =>
        sum +
        part.measures.reduce(
          (mSum, measure) =>
            mSum + (measure.notes ?? []).filter((note) => !note.rest).length,
          0
        ),
      0
    );

    if (xmlNotes !== midiNotes) {
      capabilityDowngrades.push(
        Object.freeze({
          format: "midi" as ScoreExportFormat,
          feature: "note-count",
          reason: "MIDI export may omit unsupported notation elements",
          diagnosticCode: EXPORT_DIAGNOSTIC_CODES.EXPORT_CAPABILITY_DOWNGRADE_REQUIRED,
        })
      );
      checks.push(
        validationCheck({
          id: "cross.timeline.noteCount",
          name: "Note count consistency",
          passed: false,
          severity: "warning",
          message: `MusicXML notes ${xmlNotes}, MIDI notes ${midiNotes}`,
        })
      );
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_CAPABILITY_DOWNGRADE_REQUIRED,
          "warning",
          "MIDI note count differs from MusicXML due to supported subset",
          [String(xmlNotes), String(midiNotes)]
        )
      );
    } else {
      checks.push(
        validationCheck({
          id: "cross.timeline.noteCount",
          name: "Note count consistency",
          passed: true,
          message: "Note counts match between MusicXML and MIDI",
        })
      );
    }

    const xmlTempo = xmlProjection.parts
      .flatMap((part) => part.measures)
      .flatMap((measure) => measure.directions ?? [])
      .find((direction) => direction.metronome)?.metronome?.perMinute;
    const midiTempo = midiProjection.tempoEvents[0]?.bpm;
    if (xmlTempo !== undefined && midiTempo !== undefined) {
      const tempoOk = Math.abs(xmlTempo - midiTempo) <= 1;
      checks.push(
        validationCheck({
          id: "cross.timeline.tempo",
          name: "Tempo consistency",
          passed: tempoOk,
          message: tempoOk
            ? "Tempo is consistent across MusicXML and MIDI"
            : `Tempo mismatch: MusicXML ${xmlTempo}, MIDI ${midiTempo}`,
        })
      );
      if (!tempoOk) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_CROSS_FORMAT_TIMELINE_MISMATCH,
            "error",
            "Cross-format tempo mismatch",
            [String(xmlTempo), String(midiTempo)]
          )
        );
      }
    }

    void xmlMeasures;
  }

  if (musicXml && midi && !musicXml.projection) {
    const xmlMeasures = measureCountFromMusicXml(musicXml.bytes);
    const midiNotes = noteCountFromMidi(midi.bytes);
    checks.push(
      validationCheck({
        id: "cross.artifact.timeline",
        name: "Artifact timeline inspectable",
        passed: xmlMeasures > 0 && midiNotes >= 0,
        message: `MusicXML measures ${xmlMeasures}, MIDI note-ons ${midiNotes}`,
      })
    );
  }

  if (pdf?.projection) {
    const pdfProjection = pdf.projection as PdfEngravingProjection;
    const parsed = parsePdf(pdf.bytes);
    checks.push(
      validationCheck({
        id: "cross.pdf.pageCount",
        name: "PDF page count",
        passed: parsed.pageCount === pdfProjection.pageCount,
        message: "PDF page count matches projection",
      })
    );
  }

  if (checks.length === 0) {
    checks.push(
      validationCheck({
        id: "cross.noop",
        name: "Cross-format consistency",
        passed: true,
        message: "Insufficient artifacts for cross-format comparison",
        severity: "info",
      })
    );
  }

  return Object.freeze({
    status: deriveValidationStatus(checks),
    checks: Object.freeze(checks),
    capabilityDowngrades: Object.freeze(capabilityDowngrades),
    diagnostics: sortExportDiagnostics(diagnostics),
  });
}
