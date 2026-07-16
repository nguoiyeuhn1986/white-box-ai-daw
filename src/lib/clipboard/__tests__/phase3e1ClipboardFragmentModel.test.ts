/**
 * Phase 3E.1 — Canonical clipboard fragment model contracts.
 * No copy/cut/paste execution. No UI wiring.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  CLIPBOARD_FRAGMENT_VERSION,
  computeClipboardFragmentDuration,
  createEmptyClipboardFragment,
  normalizeClipboardFragment,
  sortClipboardFragmentEntries,
  validateClipboardFragment,
  type ClipboardFragment,
  type ClipboardFragmentMetadata,
  type ClipboardNoteEntry,
} from "@/lib/clipboard";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import { zeroOffset } from "@/lib/orchestralScore/position/rational";

const CLIPBOARD_ROOT = join(process.cwd(), "src/lib/clipboard");

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function emptyMeta(): ClipboardFragmentMetadata {
  return {
    noteRouting: [],
    voiceRouting: [],
    relations: [],
    expressiveMarks: [],
    performanceMarks: [],
    staffTimeSpans: [],
  };
}

function makeNoteEntry(
  overrides: Partial<ClipboardNoteEntry> &
    Pick<ClipboardNoteEntry, "sourceNoteId">
): ClipboardNoteEntry {
  const { note: noteOverrides, ...rest } = overrides;
  return {
    sourceInstrumentId: asInstrumentId("piano"),
    sourceStaffId: asStaffId("piano-upper"),
    sourceVoiceId: asVoiceId("v1"),
    relativeMeasureOffset: 0,
    relativePosition: zeroOffset(),
    ...rest,
    note: {
      pitch: "C4",
      duration: 1,
      velocity: 80,
      instrument: "piano",
      track: "strings",
      writtenDuration: "q",
      ...noteOverrides,
    },
  };
}

function baseFragment(
  notes: ClipboardNoteEntry[],
  extras?: Partial<ClipboardFragment>
): ClipboardFragment {
  return {
    version: CLIPBOARD_FRAGMENT_VERSION,
    origin: {
      startMeasureId: asMeasureId("m1"),
      startPosition: zeroOffset(),
    },
    duration: computeClipboardFragmentDuration(notes),
    lanes: [
      {
        sourceInstrumentId: asInstrumentId("piano"),
        sourceStaffId: asStaffId("piano-upper"),
        sourceStaffIndex: 0,
      },
    ],
    notes,
    metadata: emptyMeta(),
    ...extras,
  };
}

describe("Phase 3E.1 canonical clipboard fragment model", () => {
  it("1. Empty fragment", () => {
    const empty = createEmptyClipboardFragment({
      startMeasureId: asMeasureId("m0"),
      startPosition: zeroOffset(),
    });
    expect(empty.version).toBe(1);
    expect(empty.notes).toEqual([]);
    expect(empty.lanes).toEqual([]);
    expect(empty.duration).toEqual(zeroOffset());
    const result = validateClipboardFragment(empty);
    expect(result.ok).toBe(true);
    expect(
      result.diagnostics.some(
        (d) => d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_FRAGMENT_EMPTY
      )
    ).toBe(true);
    expect(JSON.parse(JSON.stringify(empty))).toEqual(empty);
  });

  it("2. Single-note fragment", () => {
    const note = makeNoteEntry({
      sourceNoteId: asNoteId("n1"),
      relativePosition: { numerator: 1, denominator: 4 },
      note: { pitch: "E4", duration: 1, velocity: 90, instrument: "piano" },
    });
    const fragment = normalizeClipboardFragment(baseFragment([note]));
    expect(fragment.notes).toHaveLength(1);
    expect(fragment.notes[0]?.sourceNoteId).toBe("n1");
    expect(fragment.notes[0]?.note.pitch).toBe("E4");
    expect(validateClipboardFragment(fragment).ok).toBe(true);
  });

  it("3. Chord fragment", () => {
    const chord = [
      makeNoteEntry({
        sourceNoteId: asNoteId("c1"),
        relativePosition: { numerator: 0, denominator: 1 },
        note: { pitch: "C4", duration: 1, velocity: 80, instrument: "piano" },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("c2"),
        relativePosition: { numerator: 0, denominator: 1 },
        note: { pitch: "E4", duration: 1, velocity: 80, instrument: "piano" },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("c3"),
        relativePosition: { numerator: 0, denominator: 1 },
        note: { pitch: "G4", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ];
    const fragment = normalizeClipboardFragment(baseFragment(chord));
    expect(fragment.notes).toHaveLength(3);
    expect(fragment.notes.map((n) => n.note.pitch)).toEqual([
      "C4",
      "E4",
      "G4",
    ]);
    expect(validateClipboardFragment(fragment).ok).toBe(true);
  });

  it("4. Multi-staff fragment", () => {
    const notes = [
      makeNoteEntry({
        sourceNoteId: asNoteId("u1"),
        sourceStaffId: asStaffId("piano-upper"),
        note: { pitch: "C5", duration: 1, velocity: 80, instrument: "piano" },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("l1"),
        sourceStaffId: asStaffId("piano-lower"),
        note: { pitch: "C3", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ];
    const fragment = normalizeClipboardFragment(
      baseFragment(notes, {
        lanes: [
          {
            sourceInstrumentId: asInstrumentId("piano"),
            sourceStaffId: asStaffId("piano-upper"),
            sourceStaffIndex: 0,
          },
          {
            sourceInstrumentId: asInstrumentId("piano"),
            sourceStaffId: asStaffId("piano-lower"),
            sourceStaffIndex: 1,
          },
        ],
      })
    );
    expect(fragment.lanes).toHaveLength(2);
    expect(fragment.lanes.map((l) => l.sourceStaffId)).toEqual([
      "piano-upper",
      "piano-lower",
    ]);
    expect(validateClipboardFragment(fragment).ok).toBe(true);
  });

  it("5. Multi-instrument fragment", () => {
    const notes = [
      makeNoteEntry({
        sourceNoteId: asNoteId("vn1"),
        sourceInstrumentId: asInstrumentId("violin1"),
        sourceStaffId: asStaffId("violin1-staff"),
        note: {
          pitch: "A4",
          duration: 1,
          velocity: 70,
          instrument: "violin1",
        },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("vc1"),
        sourceInstrumentId: asInstrumentId("cello"),
        sourceStaffId: asStaffId("cello-staff"),
        note: {
          pitch: "C3",
          duration: 2,
          velocity: 70,
          instrument: "cello",
        },
      }),
    ];
    const fragment = normalizeClipboardFragment(
      baseFragment(notes, {
        lanes: [
          {
            sourceInstrumentId: asInstrumentId("violin1"),
            sourceStaffId: asStaffId("violin1-staff"),
            sourceStaffIndex: 0,
          },
          {
            sourceInstrumentId: asInstrumentId("cello"),
            sourceStaffId: asStaffId("cello-staff"),
            sourceStaffIndex: 1,
          },
        ],
      })
    );
    const instruments = new Set(
      fragment.notes.map((n) => n.sourceInstrumentId)
    );
    expect(instruments.size).toBe(2);
    expect(validateClipboardFragment(fragment).ok).toBe(true);
  });

  it("6. Rational relative positions", () => {
    const note = makeNoteEntry({
      sourceNoteId: asNoteId("r1"),
      relativeMeasureOffset: 1,
      relativePosition: { numerator: 2, denominator: 4 },
    });
    const fragment = normalizeClipboardFragment(baseFragment([note]));
    expect(fragment.notes[0]?.relativePosition).toEqual({
      numerator: 1,
      denominator: 2,
    });
    expect(fragment.notes[0]?.relativeMeasureOffset).toBe(1);
    expect(typeof fragment.notes[0]?.relativePosition.numerator).toBe("number");
    expect(typeof fragment.notes[0]?.relativePosition.denominator).toBe(
      "number"
    );
  });

  it("7. Deterministic ordering", () => {
    const unsorted = [
      makeNoteEntry({
        sourceNoteId: asNoteId("z"),
        relativeMeasureOffset: 1,
        relativePosition: { numerator: 0, denominator: 1 },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("a"),
        relativeMeasureOffset: 0,
        relativePosition: { numerator: 1, denominator: 4 },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("b"),
        relativeMeasureOffset: 0,
        relativePosition: { numerator: 0, denominator: 1 },
      }),
    ];
    const sorted = sortClipboardFragmentEntries(unsorted);
    expect(sorted.map((n) => n.sourceNoteId)).toEqual(["b", "a", "z"]);
    const again = sortClipboardFragmentEntries(sorted);
    expect(again.map((n) => n.sourceNoteId)).toEqual(["b", "a", "z"]);
  });

  it("8. Duplicate note rejection", () => {
    const notes = [
      makeNoteEntry({ sourceNoteId: asNoteId("dup") }),
      makeNoteEntry({
        sourceNoteId: asNoteId("dup"),
        note: { pitch: "D4", duration: 1, velocity: 80, instrument: "piano" },
      }),
    ];
    const result = validateClipboardFragment(baseFragment(notes));
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) => d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_NOTE_DUPLICATE
      )
    ).toBe(true);
  });

  it("9. Invalid duration rejection", () => {
    const badNote = makeNoteEntry({
      sourceNoteId: asNoteId("bad"),
      note: { pitch: "C4", duration: -1, velocity: 80, instrument: "piano" },
    });
    const result = validateClipboardFragment(baseFragment([badNote]));
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_DURATION_INVALID
      )
    ).toBe(true);

    const badFragmentDuration = baseFragment(
      [makeNoteEntry({ sourceNoteId: asNoteId("ok") })],
      { duration: { numerator: 1, denominator: 0 } }
    );
    const result2 = validateClipboardFragment(badFragmentDuration);
    expect(result2.ok).toBe(false);
    expect(
      result2.diagnostics.some(
        (d) =>
          d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_DURATION_INVALID
      )
    ).toBe(true);
  });

  it("10. Metadata containers are serializable", () => {
    const n1 = asNoteId("m-n1");
    const n2 = asNoteId("m-n2");
    const notes = [
      makeNoteEntry({ sourceNoteId: n1 }),
      makeNoteEntry({
        sourceNoteId: n2,
        relativePosition: { numerator: 1, denominator: 4 },
      }),
    ];
    const metadata: ClipboardFragmentMetadata = {
      noteRouting: [
        {
          sourceNoteId: n1,
          sourceStaffId: asStaffId("piano-upper"),
          sourceVoiceId: asVoiceId("v1"),
          origin: "explicit",
        },
      ],
      voiceRouting: [
        {
          sourceNoteId: n1,
          sourceVoiceId: asVoiceId("v1"),
          origin: "explicit",
        },
      ],
      relations: [
        {
          kind: "tie",
          sourceRelationId: "tie-1",
          sourceNoteIds: [n1, n2],
          sourceInstrumentId: asInstrumentId("piano"),
          sourceVoiceId: asVoiceId("v1"),
        },
      ],
      expressiveMarks: [
        {
          kind: "articulation",
          sourceMarkId: "art-1",
          sourceNoteIds: [n1],
          fields: { articulationKind: "staccato" },
        },
      ],
      performanceMarks: [
        {
          kind: "singleTremolo",
          sourceMarkId: "trm-1",
          sourceNoteIds: [n1],
          fields: { strokes: 2 },
        },
      ],
      staffTimeSpans: [
        {
          kind: "pedal",
          sourceMarkId: "ped-1",
          sourceInstrumentId: asInstrumentId("piano"),
          sourceStaffId: asStaffId("piano-lower"),
          relativeStart: {
            relativeMeasureOffset: 0,
            relativePosition: zeroOffset(),
          },
          relativeEnd: {
            relativeMeasureOffset: 0,
            relativePosition: { numerator: 1, denominator: 1 },
          },
          fields: { pedalKind: "sustain" },
        },
      ],
    };
    const fragment = normalizeClipboardFragment(
      baseFragment(notes, { metadata })
    );
    const json = JSON.stringify(fragment);
    const parsed = JSON.parse(json) as ClipboardFragment;
    expect(parsed.metadata.relations[0]?.kind).toBe("tie");
    expect(parsed.metadata.expressiveMarks[0]?.fields.articulationKind).toBe(
      "staccato"
    );
    expect(parsed.metadata.staffTimeSpans[0]?.kind).toBe("pedal");
    expect(validateClipboardFragment(fragment).ok).toBe(true);
  });

  it("11. No store/React/VexFlow references", () => {
    const files = readdirSync(CLIPBOARD_ROOT).filter((f) => f.endsWith(".ts"));
    const forbidden = [
      /from\s+["']react["']/,
      /from\s+["']react-dom["']/,
      /from\s+["']zustand["']/,
      /useMusicStore/,
      /from\s+["'][^"']*vexflow/i,
      /\bdocument\.(get|query|create|body|documentElement)/,
      /\bwindow\./,
      /localStorage/,
      /HTMLElement/,
      /SVGElement/,
    ];
    for (const file of files) {
      if (file.includes(".test.")) continue;
      const source = readFileSync(join(CLIPBOARD_ROOT, file), "utf8");
      for (const pattern of forbidden) {
        expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
      }
    }
  });

  it("12. Input immutability", () => {
    const notes = [
      makeNoteEntry({
        sourceNoteId: asNoteId("im1"),
        relativePosition: { numerator: 2, denominator: 4 },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("im0"),
        relativePosition: zeroOffset(),
      }),
    ];
    const fragment = freezeDeep(baseFragment(notes));
    const originalJson = JSON.stringify(fragment);
    const normalized = normalizeClipboardFragment(fragment);
    expect(JSON.stringify(fragment)).toBe(originalJson);
    expect(normalized.notes.map((n) => n.sourceNoteId)).toEqual(["im0", "im1"]);
    const validation = validateClipboardFragment(fragment);
    expect(JSON.stringify(fragment)).toBe(originalJson);
    expect(validation.ok).toBe(true);
  });

  it("13. Normalize is idempotent", () => {
    const notes = [
      makeNoteEntry({
        sourceNoteId: asNoteId("id2"),
        relativePosition: { numerator: 2, denominator: 8 },
      }),
      makeNoteEntry({
        sourceNoteId: asNoteId("id1"),
        relativePosition: { numerator: 0, denominator: 1 },
      }),
    ];
    const once = normalizeClipboardFragment(baseFragment(notes));
    const twice = normalizeClipboardFragment(once);
    expect(twice).toEqual(once);
  });

  it("14. Unknown version rejected", () => {
    const fragment = baseFragment([
      makeNoteEntry({ sourceNoteId: asNoteId("v") }),
    ]) as ClipboardFragment;
    const bad = {
      ...fragment,
      version: 99 as ClipboardFragment["version"],
    };
    const result = validateClipboardFragment(bad);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_VERSION_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("15. Source IDs remain source references only", () => {
    const entry = makeNoteEntry({
      sourceNoteId: asNoteId("src-note"),
      sourceInstrumentId: asInstrumentId("src-inst"),
      sourceStaffId: asStaffId("src-staff"),
      sourceVoiceId: asVoiceId("src-voice"),
    });
    const fragment = normalizeClipboardFragment(
      baseFragment([entry], {
        sourceDocumentId: "doc-abc",
        metadata: {
          ...emptyMeta(),
          noteRouting: [
            {
              sourceNoteId: asNoteId("src-note"),
              sourceStaffId: asStaffId("src-staff"),
              origin: "explicit",
            },
          ],
          relations: [
            {
              kind: "slur",
              sourceRelationId: "src-slur",
              sourceNoteIds: [asNoteId("src-note")],
            },
          ],
        },
      })
    );
    const json = JSON.stringify(fragment);
    expect(json).toContain("sourceNoteId");
    expect(json).toContain("sourceInstrumentId");
    expect(json).toContain("sourceStaffId");
    expect(json).toContain("sourceVoiceId");
    expect(json).toContain("sourceDocumentId");
    expect(json).not.toMatch(/destination/i);
    expect(json).not.toMatch(/"targetNoteId"/);
    expect(json).not.toMatch(/"paste"/);
    // Payload must not carry a live note id field
    expect(fragment.notes[0]?.note).not.toHaveProperty("id");
    expect(fragment.notes[0]?.note).not.toHaveProperty("time");
  });

  it("rejects relation with missing endpoint dependency", () => {
    const fragment = baseFragment(
      [makeNoteEntry({ sourceNoteId: asNoteId("only") })],
      {
        metadata: {
          ...emptyMeta(),
          relations: [
            {
              kind: "tie",
              sourceRelationId: "orphan-tie",
              sourceNoteIds: [asNoteId("only"), asNoteId("missing")],
            },
          ],
        },
      }
    );
    const result = validateClipboardFragment(fragment);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_RELATION_DEPENDENCY_MISSING
      )
    ).toBe(true);
  });

  it("rejects duplicate staff lanes", () => {
    const fragment = baseFragment(
      [makeNoteEntry({ sourceNoteId: asNoteId("n") })],
      {
        lanes: [
          {
            sourceInstrumentId: asInstrumentId("piano"),
            sourceStaffId: asStaffId("piano-upper"),
            sourceStaffIndex: 0,
          },
          {
            sourceInstrumentId: asInstrumentId("piano"),
            sourceStaffId: asStaffId("piano-upper"),
            sourceStaffIndex: 1,
          },
        ],
      }
    );
    const result = validateClipboardFragment(fragment);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_STAFF_LANE_DUPLICATE
      )
    ).toBe(true);
  });
});
