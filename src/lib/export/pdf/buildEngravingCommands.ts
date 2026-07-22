/**
 * Phase 7.4 — Build renderer-neutral vector drawing commands from export snapshots.
 */

import { pitchToMidi } from "@/lib/pitchUtils";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import {
  APPROVED_NOTATION_FONT,
  APPROVED_TEXT_FONT,
} from "./fontResolver";
import { mmToPoints } from "./units";
import type {
  PdfPageProjection,
  PdfSemanticReference,
  PdfSystemPlacement,
  VectorDrawingCommand,
} from "./types";

const CROSS_SYSTEM_SLUR_KIND = "slur";

void CROSS_SYSTEM_SLUR_KIND;

const STAFF_LINE_SPACING = 8;
const STAFF_LINE_COUNT = 5;

function staffTopY(system: PdfSystemPlacement): number {
  return system.yOffsetPoints + mmToPoints(4);
}

function measureWidthPoints(contentWidthPoints: number, measureCount: number): number {
  return contentWidthPoints / Math.max(1, measureCount);
}

export function buildStaffLineCommands(input: {
  system: PdfSystemPlacement;
  staffIndex: number;
  leftX: number;
  widthPoints: number;
}): VectorDrawingCommand[] {
  const top = staffTopY(input.system) + input.staffIndex * STAFF_LINE_SPACING * 2;
  const commands: VectorDrawingCommand[] = [];
  for (let line = 0; line < STAFF_LINE_COUNT; line += 1) {
    const y = top + line * STAFF_LINE_SPACING;
    commands.push(
      Object.freeze({
        kind: "line",
        x1: input.leftX,
        y1: y,
        x2: input.leftX + input.widthPoints,
        y2: y,
        strokeWidth: 0.75,
        strokeColor: "#000000",
      })
    );
  }
  return commands;
}

export function buildStaffGroupBraceCommand(input: {
  system: PdfSystemPlacement;
  staffCount: number;
  leftX: number;
}): VectorDrawingCommand {
  const top = staffTopY(input.system);
  const bottom =
    top + (input.staffCount - 1) * STAFF_LINE_SPACING * 2 + STAFF_LINE_SPACING * 4;
  return Object.freeze({
    kind: "path",
    d: `M ${input.leftX - 8} ${top} Q ${input.leftX - 14} ${(top + bottom) / 2} ${input.leftX - 8} ${bottom}`,
    strokeColor: "#000000",
    strokeWidth: 1.25,
  });
}

export function buildNoteGlyphCommands(input: {
  snapshot: CanonicalExportSnapshot;
  system: PdfSystemPlacement;
  leftX: number;
  measureWidth: number;
  measureIds: readonly string[];
  pitchDisplay: "concert" | "written";
  semanticReferences: PdfSemanticReference[];
  commandStartIndex: number;
}): VectorDrawingCommand[] {
  const commands: VectorDrawingCommand[] = [];
  const measureSet = new Set(input.measureIds.map(String));
  const notes = input.snapshot.notation.notes.filter((note) => {
    const measureIndex = Math.floor(note.time);
    const measureId = input.snapshot.measures[measureIndex]?.id;
    return measureId ? measureSet.has(String(measureId)) : false;
  });

  for (const note of notes) {
    const measureIndex = Math.floor(note.time);
    const measurePos = input.measureIds.findIndex(
      (id) => String(id) === String(input.snapshot.measures[measureIndex]?.id)
    );
    const x =
      input.leftX +
      Math.max(0, measurePos) * input.measureWidth +
      (note.time - measureIndex) * input.measureWidth * 0.8 +
      12;
    const midi = pitchToMidi(note.pitch);
    const staffLine = 2 - Math.round((midi - 60) / 2);
    const y = staffTopY(input.system) + staffLine * (STAFF_LINE_SPACING / 2);
    const commandIndex = input.commandStartIndex + commands.length;
    input.semanticReferences.push(
      Object.freeze({
        entityKind: "note",
        entityId: String(note.id),
        commandIndex,
      })
    );
    commands.push(
      Object.freeze({
        kind: "glyph",
        x,
        y,
        glyphId: "noteheadBlack",
        fontFamily: APPROVED_NOTATION_FONT,
        fontSize: 24,
        fillColor: "#000000",
      })
    );
    if (note.duration >= 1) {
      commands.push(
        Object.freeze({
          kind: "line",
          x1: x + 6,
          y1: y - 18,
          x2: x + 6,
          y2: y + 2,
          strokeWidth: 1,
          strokeColor: "#000000",
        })
      );
    }
  }
  return commands;
}

export function buildMultimeasureRestCommands(input: {
  system: PdfSystemPlacement;
  leftX: number;
  widthPoints: number;
  count: number;
}): VectorDrawingCommand[] {
  const y = staffTopY(input.system) + STAFF_LINE_SPACING * 2;
  return [
    Object.freeze({
      kind: "rectangle",
      x: input.leftX + 20,
      y: y - 4,
      width: input.widthPoints - 40,
      height: 8,
      fillColor: "#000000",
    }),
    Object.freeze({
      kind: "text",
      x: input.leftX + input.widthPoints / 2,
      y: y - 16,
      text: String(input.count),
      fontFamily: APPROVED_TEXT_FONT,
      fontSize: 12,
      textAlign: "center",
      fillColor: "#000000",
    }),
  ];
}

export function buildHairpinCommands(input: {
  system: PdfSystemPlacement;
  leftX: number;
  widthPoints: number;
  kind: "crescendo" | "decrescendo" | "diminuendo";
  hairpinId: string;
  semanticReferences: PdfSemanticReference[];
  commandStartIndex: number;
}): VectorDrawingCommand[] {
  const y = staffTopY(input.system) + STAFF_LINE_SPACING * 5;
  const commandIndex = input.commandStartIndex;
  input.semanticReferences.push(
    Object.freeze({
      entityKind: "hairpin",
      entityId: input.hairpinId,
      commandIndex,
    })
  );
  if (input.kind === "crescendo") {
    return [
      Object.freeze({
        kind: "line",
        x1: input.leftX + 20,
        y1: y,
        x2: input.leftX + input.widthPoints - 20,
        y2: y - 10,
        strokeWidth: 1.5,
        strokeColor: "#000000",
      }),
      Object.freeze({
        kind: "line",
        x1: input.leftX + 20,
        y1: y,
        x2: input.leftX + input.widthPoints - 20,
        y2: y + 10,
        strokeWidth: 1.5,
        strokeColor: "#000000",
      }),
    ];
  }
  return [
    Object.freeze({
      kind: "line",
      x1: input.leftX + 20,
      y1: y - 10,
      x2: input.leftX + input.widthPoints - 20,
      y2: y,
      strokeWidth: 1.5,
      strokeColor: "#000000",
    }),
    Object.freeze({
      kind: "line",
      x1: input.leftX + 20,
      y1: y + 10,
      x2: input.leftX + input.widthPoints - 20,
      y2: y,
      strokeWidth: 1.5,
      strokeColor: "#000000",
    }),
  ];
}

export function buildPedalCommands(input: {
  system: PdfSystemPlacement;
  leftX: number;
  widthPoints: number;
  pedalId: string;
  semanticReferences: PdfSemanticReference[];
  commandStartIndex: number;
}): VectorDrawingCommand[] {
  const y = staffTopY(input.system) + STAFF_LINE_SPACING * 6;
  input.semanticReferences.push(
    Object.freeze({
      entityKind: "pedal",
      entityId: input.pedalId,
      commandIndex: input.commandStartIndex,
    })
  );
  return [
    Object.freeze({
      kind: "line",
      x1: input.leftX + 10,
      y1: y,
      x2: input.leftX + input.widthPoints - 10,
      y2: y,
      strokeWidth: 1,
      strokeColor: "#000000",
      dashArray: Object.freeze([4, 3]),
    }),
    Object.freeze({
      kind: "text",
      x: input.leftX + 12,
      y: y - 4,
      text: "Ped.",
      fontFamily: APPROVED_TEXT_FONT,
      fontSize: 10,
      fontStyle: "italic",
      fillColor: "#000000",
    }),
  ];
}

export function buildOttavaCommands(input: {
  system: PdfSystemPlacement;
  leftX: number;
  widthPoints: number;
  label: string;
  ottavaId: string;
  semanticReferences: PdfSemanticReference[];
  commandStartIndex: number;
}): VectorDrawingCommand[] {
  const y = staffTopY(input.system) - 12;
  input.semanticReferences.push(
    Object.freeze({
      entityKind: "ottava",
      entityId: input.ottavaId,
      commandIndex: input.commandStartIndex,
    })
  );
  return [
    Object.freeze({
      kind: "text",
      x: input.leftX + 8,
      y,
      text: input.label,
      fontFamily: APPROVED_TEXT_FONT,
      fontSize: 11,
      fontStyle: "italic",
      fillColor: "#000000",
    }),
    Object.freeze({
      kind: "line",
      x1: input.leftX + 30,
      y1: y - 2,
      x2: input.leftX + input.widthPoints - 10,
      y2: y - 2,
      strokeWidth: 0.75,
      strokeColor: "#000000",
      dashArray: Object.freeze([3, 2]),
    }),
  ];
}

export function buildPageChromeCommands(page: PdfPageProjection): VectorDrawingCommand[] {
  const commands: VectorDrawingCommand[] = [];
  if (page.headerText) {
    commands.push(
      Object.freeze({
        kind: "text",
        x: page.widthPoints / 2,
        y: mmToPoints(page.contentArea.topMm) - 8,
        text: page.headerText,
        fontFamily: APPROVED_TEXT_FONT,
        fontSize: 12,
        fontWeight: "bold",
        textAlign: "center",
        fillColor: "#000000",
      })
    );
  }
  if (page.footerText) {
    commands.push(
      Object.freeze({
        kind: "text",
        x: page.widthPoints / 2,
        y: page.heightPoints - mmToPoints(page.contentArea.bottomMm) + 16,
        text: page.footerText,
        fontFamily: APPROVED_TEXT_FONT,
        fontSize: 10,
        textAlign: "center",
        fillColor: "#000000",
      })
    );
  }
  return commands;
}

export function buildPageDrawingCommands(input: {
  snapshot: CanonicalExportSnapshot;
  page: PdfPageProjection;
  pitchDisplay: "concert" | "written";
  staffCount: number;
  diagnostics: ExportDiagnostic[];
}): {
  commands: readonly VectorDrawingCommand[];
  semanticReferences: readonly PdfSemanticReference[];
} {
  void input.diagnostics;
  const semanticReferences: PdfSemanticReference[] = [];
  const commands: VectorDrawingCommand[] = [...buildPageChromeCommands(input.page)];
  const leftX = mmToPoints(input.page.contentArea.leftMm);
  const contentWidth = mmToPoints(input.page.contentArea.widthMm);

  for (const system of input.page.systems) {
    const measureWidth = measureWidthPoints(contentWidth, system.measureIds.length);
    for (let staffIndex = 0; staffIndex < input.staffCount; staffIndex += 1) {
      commands.push(
        ...buildStaffLineCommands({
          system,
          staffIndex,
          leftX,
          widthPoints: measureWidth * system.measureIds.length,
        })
      );
    }
    if (input.staffCount > 1) {
      commands.push(
        buildStaffGroupBraceCommand({
          system,
          staffCount: input.staffCount,
          leftX,
        })
      );
    }
    commands.push(
      ...buildNoteGlyphCommands({
        snapshot: input.snapshot,
        system,
        leftX,
        measureWidth,
        measureIds: system.measureIds,
        pitchDisplay: input.pitchDisplay,
        semanticReferences,
        commandStartIndex: commands.length,
      })
    );

    const hairpins = Object.values(
      input.snapshot.notation.expressiveMarks?.hairpins ?? {}
    );
    if (hairpins[0]) {
      commands.push(
        ...buildHairpinCommands({
          system,
          leftX,
          widthPoints: measureWidth * system.measureIds.length,
          kind:
            hairpins[0].kind === "diminuendo"
              ? "decrescendo"
              : hairpins[0].kind,
          hairpinId: String(hairpins[0].id),
          semanticReferences,
          commandStartIndex: commands.length,
        })
      );
    }

    const pedals = Object.values(input.snapshot.notation.performanceMarks?.pedals ?? {});
    if (pedals[0]) {
      commands.push(
        ...buildPedalCommands({
          system,
          leftX,
          widthPoints: measureWidth * system.measureIds.length,
          pedalId: String(pedals[0].id),
          semanticReferences,
          commandStartIndex: commands.length,
        })
      );
    }

    const ottavas = Object.values(input.snapshot.notation.performanceMarks?.ottavas ?? {});
    if (ottavas[0]) {
      commands.push(
        ...buildOttavaCommands({
          system,
          leftX,
          widthPoints: measureWidth * system.measureIds.length,
          label: ottavas[0].kind === "8va" ? "8va" : "8vb",
          ottavaId: String(ottavas[0].id),
          semanticReferences,
          commandStartIndex: commands.length,
        })
      );
    }

    if (system.measureIds.length >= 2) {
      commands.push(
        ...buildMultimeasureRestCommands({
          system,
          leftX,
          widthPoints: measureWidth * system.measureIds.length,
          count: system.measureIds.length,
        })
      );
    }
  }

  return { commands: Object.freeze(commands), semanticReferences: Object.freeze(semanticReferences) };
}
