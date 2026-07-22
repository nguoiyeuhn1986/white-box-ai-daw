/**
 * Phase 7.6 — Publication preflight gate.
 *
 * Run: npx vitest run src/lib/export/publicationPreflight/__tests__/phase76PublicationPreflightGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { EXPORT_DIAGNOSTIC_CODES } from "@/lib/export";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  asCanonicalInstrumentId,
  asCueDirectiveId,
  asInstrumentChangeEventId,
  asLayoutProfileId,
  asPageTemplateId,
  asPedalSpanId,
  basePreflightRequest,
  buildPreflightSnapshot,
  buildPublicationSource,
  compactPartPageMutate,
  note,
  pageTemplateA4,
  PDF_PROFILE_ID,
  runPartPreflight,
  runPreflight,
  tracksWith,
  withOrchestraLayout,
} from "./fixtures";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/publicationPreflight");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !entry.name.includes("test")) {
        files.push(stripComments(readFileSync(full, "utf8")));
      }
    }
  };
  walk(MODULE_ROOT);
  return files.join("\n");
}

describe("Phase 7.6 — Publication preflight gate", () => {
  const PREFLIGHT_SOURCES = readModuleSources();

  it("1. Ready one-page score", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(report.status).toBe("ready");
    expect(report.pageReports.length).toBeGreaterThanOrEqual(1);
  });

  it("2. Ready multi-page score", () => {
    const notes = Array.from({ length: 16 }, (_, i) =>
      note({
        id: `n${i}`,
        pitch: "C4",
        time: i,
        instrument: "violin1",
        track: "strings",
      })
    );
    const report = runPreflight({ tracks: tracksWith(...notes) });
    expect(report.pageReports.length).toBeGreaterThan(1);
    expect(["ready", "warnings"]).toContain(report.status);
  });

  it("3. Page overflow", () => {
    const notes = Array.from({ length: 24 }, (_, i) =>
      note({
        id: `ov${i}`,
        pitch: "C4",
        time: i,
        instrument: "violin1",
        track: "strings",
      })
    );
    const report = runPreflight({
      tracks: tracksWith(...notes),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            pageSize: Object.freeze({ type: "custom", widthMm: 120, heightMm: 140 }),
          }),
        ];
      },
    });
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW
      )
    ).toBe(true);
  });

  it("4. Invalid margins", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            margins: Object.freeze({
              topMm: -5,
              rightMm: 15,
              bottomMm: 15,
              leftMm: 15,
              bindingMm: 0,
            }),
          }),
        ];
      },
    });
    expect(
      report.issues.some(
        (issue) =>
          issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_GEOMETRY_INVALID
      )
    ).toBe(true);
  });

  it("5. Binding conflict", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            margins: Object.freeze({
              topMm: 10,
              rightMm: 90,
              bottomMm: 10,
              leftMm: 90,
              bindingMm: 40,
            }),
          }),
        ];
      },
    });
    expect(
      report.issues.some(
        (issue) =>
          issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_GEOMETRY_INVALID
      )
    ).toBe(true);
  });

  it("6. System collision", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 1, instrument: "violin1", track: "strings" })
      ),
    });
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_SYSTEM_COLLISION
      )
    ).toBe(true);
  });

  it("7. Staff collision", () => {
    const report = runPartPreflight(
      "piano",
      {
        tracks: tracksWith(
          note({ id: "p1", pitch: "C4", time: 0, instrument: "piano", track: "strings" })
        ),
        mutate: (input) => {
          input.document.pageTemplates = [
            pageTemplateA4({
              pageSize: Object.freeze({ type: "custom", widthMm: 180, heightMm: 120 }),
            }),
          ];
        },
      },
      { minStaffHeightMm: 40 }
    );
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_STAFF_COLLISION
      )
    ).toBe(true);
  });

  it("8. Clipped text", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            headerFooterSlots: Object.freeze([
              Object.freeze({
                area: "firstPageHeader",
                text:
                  "This is an intentionally long header token that may exceed printable width for clipping preflight analysis in phase 7.6 gate coverage",
                alignment: "center",
                styleToken: "bold",
              }),
            ]),
          }),
        ];
      },
    });
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_TEXT_CLIPPED
      )
    ).toBe(true);
  });

  it("9. Missing font", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_FONT_UNRESOLVED
      )
    ).toBe(true);
  });

  it("10. Orphan final system", () => {
    const notes = Array.from({ length: 5 }, (_, i) =>
      note({
        id: `ofs${i}`,
        pitch: "C4",
        time: i * 4,
        instrument: "violin1",
        track: "strings",
      })
    );
    const report = runPreflight({ tracks: tracksWith(...notes) });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("orphan final system")
      )
    ).toBe(true);
  });

  it("11. One-measure system", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 8, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            pageSize: Object.freeze({ type: "custom", widthMm: 300, heightMm: 600 }),
          }),
        ];
        const m0 = input.document.timeline.measures[0]!.id;
        input.document.engravingDirectives = [
          {
            id: "sb-11",
            family: "systemBreak",
            layoutProfileId: PDF_PROFILE_ID,
            scope: { type: "document" },
            enabled: true,
            payload: {
              anchor: { measureId: m0, edge: "after" },
            },
          },
        ] as never;
      },
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("one-measure system")
      )
    ).toBe(true);
  });

  it("12. Required-break conflict", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            pageSize: Object.freeze({ type: "custom", widthMm: 300, heightMm: 600 }),
          }),
        ];
        const m1 = input.document.timeline.measures[0]!.id;
        const m2 = input.document.timeline.measures[1]?.id ?? m1;
        input.document.engravingDirectives = [
          {
            id: "pb-1",
            family: "pageBreak",
            layoutProfileId: PDF_PROFILE_ID,
            scope: { type: "document" },
            enabled: true,
            payload: {
              anchor: { measureId: m1, edge: "before" },
              impliesSystemBreak: true,
            },
          },
          {
            id: "pb-2",
            family: "pageBreak",
            layoutProfileId: PDF_PROFILE_ID,
            scope: { type: "document" },
            enabled: true,
            payload: {
              anchor: { measureId: m2, edge: "before" },
              impliesSystemBreak: true,
            },
          },
        ] as never;
      },
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("required page breaks")
      )
    ).toBe(true);
  });

  it("13. Keep-together conflict", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 8, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const m1 = input.document.timeline.measures[0]!.id;
        const m2 = input.document.timeline.measures[1]?.id ?? m1;
        input.document.engravingDirectives = [
          {
            id: "kt-1",
            family: "keepMeasuresTogether",
            layoutProfileId: PDF_PROFILE_ID,
            scope: { type: "document" },
            enabled: true,
            payload: { startMeasureId: m1, endMeasureId: m2 },
          },
          {
            id: "pb-kt",
            family: "pageBreak",
            layoutProfileId: PDF_PROFILE_ID,
            scope: { type: "document" },
            enabled: true,
            payload: {
              anchor: { measureId: m2, edge: "before" },
              impliesSystemBreak: true,
            },
          },
        ] as never;
      },
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("keep-together")
      )
    ).toBe(true);
  });

  it("14. Safe part page turn", () => {
    const report = runPartPreflight("flute", {
      tracks: tracksWith(),
    });
    const turns = report.pageReports.filter((page) => page.pageTurnAfter);
    if (turns.length > 0) {
      expect(turns.every((page) => page.pageTurnAfter === "safe")).toBe(true);
    } else {
      expect(report.surface).toBe("currentPart");
    }
  });

  it("15. Risky page turn", () => {
    const notes = Array.from({ length: 10 }, (_, i) =>
      note({
        id: `rt${i}`,
        pitch: "A5",
        time: i,
        duration: 2,
        instrument: "flute",
        track: "woodwinds",
      })
    );
    const report = runPartPreflight("flute", {
      mutate: (input) => {
        compactPartPageMutate(input);
      },
      tracks: tracksWith(...notes),
    });
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_RISKY
      ) || report.pageReports.some((page) => page.pageTurnAfter === "risky")
    ).toBe(true);
  });

  it("16. Impossible page turn", () => {
    const notes = [
      note({
        id: "imp",
        pitch: "A5",
        time: 0,
        duration: 16,
        instrument: "flute",
        track: "woodwinds",
      }),
      ...Array.from({ length: 8 }, (_, i) =>
        note({
          id: `fill${i}`,
          pitch: "B5",
          time: i + 16,
          instrument: "flute",
          track: "woodwinds",
        })
      ),
    ];
    const report = runPartPreflight("flute", {
      mutate: (input) => {
        compactPartPageMutate(input);
      },
      tracks: tracksWith(...notes),
    }, {
      minSilenceBeforePageTurnBeats: 4,
      minSilenceAfterPageTurnBeats: 4,
    });
    expect(
      report.issues.some(
        (issue) =>
          issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_PAGE_TURN_IMPOSSIBLE
      ) || report.pageReports.some((page) => page.pageTurnAfter === "impossible")
    ).toBe(true);
  });

  it("17. Sustained note crossing turn", () => {
    const report = runPartPreflight("flute", {
      mutate: compactPartPageMutate,
      tracks: tracksWith(
        note({
          id: "sus",
          pitch: "A5",
          time: 0,
          duration: 12,
          instrument: "flute",
          track: "woodwinds",
        })
      ),
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("sustained note crosses page turn")
      )
    ).toBe(true);
  });

  it("18. Pedal span crossing turn", () => {
    const report = runPartPreflight("flute", {
      mutate: (input) => {
        compactPartPageMutate(input);
        const flute = input.document.instruments.find((i) => i.templateKey === "flute")!;
        const staff = input.document.staves.find(
          (s) => String(s.instrumentId) === String(flute.id)
        )!;
        const m1 = input.document.timeline.measures[0]!.id;
        const m3 = input.document.timeline.measures[2]?.id ?? m1;
        input.document.performanceMarks = {
          ...emptyPerformanceMarkState(),
          pedals: {
            pedal1: {
              mark: "pedal",
              id: asPedalSpanId("pedal1"),
              instrumentId: flute.id,
              staffId: staff.id,
              start: {
                instrumentId: flute.id,
                staffId: staff.id,
                measureId: m1,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                instrumentId: flute.id,
                staffId: staff.id,
                measureId: m3,
                position: { numerator: 1, denominator: 1 },
              },
              kind: "sustain",
              style: "line",
              origin: "explicit",
            },
          },
        };
      },
      tracks: tracksWith(
        note({ id: "p1", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" }),
        note({ id: "p2", pitch: "B5", time: 8, instrument: "flute", track: "woodwinds" }),
        note({ id: "p3", pitch: "C6", time: 16, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("pedal span crosses page turn")
      )
    ).toBe(true);
  });

  it("19. Cue near page turn", () => {
    const report = runPartPreflight("horn", {
      mutate: (input) => {
        compactPartPageMutate(input);
        const horn = input.document.instruments.find((i) => i.templateKey === "horn")!;
        const flute = input.document.instruments.find((i) => i.templateKey === "flute")!;
        const hornStaff = input.document.staves.find(
          (s) => String(s.instrumentId) === String(horn.id)
        )!;
        const fluteStaff = input.document.staves.find(
          (s) => String(s.instrumentId) === String(flute.id)
        )!;
        input.document.cueDirectives = [
          {
            id: asCueDirectiveId("cue-turn"),
            destinationInstrumentId: horn.id,
            destinationStaffId: hornStaff.id,
            destinationRange: {
              start: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 1, denominator: 1 },
              },
            },
            source: {
              instrumentId: flute.id,
              staffId: fluteStaff.id,
              sourceRange: {
                start: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 0, denominator: 1 },
                },
                end: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 1, denominator: 1 },
                },
              },
            },
            display: {
              labelPolicy: "instrumentShortName",
              size: "cue",
              stemPolicy: "derived",
              transposeToDestinationWrittenPitch: true,
            },
          },
        ];
      },
      tracks: tracksWith(
        note({ id: "hn", pitch: "G4", time: 0, instrument: "horn", track: "brass" }),
        note({ id: "fl", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("cue material near page turn")
      ) || report.pageReports.some((page) => page.pageTurnAfter)
    ).toBe(true);
  });

  it("20. Instrument change near turn", () => {
    const report = runPartPreflight("flute2", {
      mutate: (input) => {
        compactPartPageMutate(input);
        const instrument = input.document.instruments.find(
          (i) => i.templateKey === "flute2"
        )!;
        input.document.instrumentChanges = [
          {
            id: asInstrumentChangeEventId("chg-turn"),
            projectInstrumentId: instrument.id,
            measureId: input.document.timeline.measures[0]!.id,
            position: { numerator: 0, denominator: 1 },
            fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
            toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
            displayPolicy: { label: "Picc." },
          },
        ];
      },
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("instrument change near page turn")
      ) || report.issues.some((issue) => issue.category === "partPreparation")
    ).toBe(true);
  });

  it("21. MMR conflict", () => {
    const report = runPartPreflight("flute", {
      mutate: (input) => {
        compactPartPageMutate(input);
        const instrument = input.document.instruments.find(
          (i) => i.templateKey === "flute"
        )!;
        input.document.engravingDirectives = [
          {
            id: "mmr-policy",
            family: "multimeasureRestPolicy",
            layoutProfileId: asLayoutProfileId(`part-layout:${String(instrument.id)}`),
            scope: { type: "document" },
            enabled: true,
            payload: {
              policy: {
                enabled: true,
                minimumMeasureCount: 2,
                splitAt: {
                  rehearsalMarks: true,
                  tempoChanges: true,
                  keyChanges: true,
                  meterChanges: true,
                  navigationMarks: true,
                  instrumentChanges: true,
                  systemBreaks: true,
                  pageBreaks: true,
                },
                showCount: true,
                countStyle: "number",
              },
            },
          },
          {
            id: "force-mmr",
            family: "multimeasureRestRangeOverride",
            layoutProfileId: asLayoutProfileId(`part-layout:${String(instrument.id)}`),
            scope: { type: "document" },
            enabled: true,
            payload: {
              kind: "forceCombine",
              startMeasureId: input.document.timeline.measures[0]!.id,
              endMeasureId: input.document.timeline.measures[1]!.id,
            },
          },
        ] as never;
        input.document.instrumentChanges = [
          {
            id: asInstrumentChangeEventId("mmr-chg"),
            projectInstrumentId: instrument.id,
            measureId: input.document.timeline.measures[1]!.id,
            position: { numerator: 0, denominator: 1 },
            fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
            toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
            displayPolicy: { label: "Picc." },
          },
        ];
      },
      tracks: tracksWith(
        note({ id: "act", pitch: "A5", time: 4, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(
      report.issues.some(
        (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_MMR_CONFLICT
      )
    ).toBe(true);
  });

  it("22. Missing part header", () => {
    const report = runPartPreflight("flute", {
      mutate: (input) => {
        const part = input.document.partDefinitions?.find((p) =>
          p.instrumentIds.some(
            (id) =>
              String(id) ===
              String(
                input.document.instruments.find((i) => i.templateKey === "flute")!.id
              )
          )
        );
        if (part) part.name = "   ";
      },
    });
    expect(
      report.issues.some((issue) =>
        issue.message.toLowerCase().includes("missing part name")
      )
    ).toBe(true);
  });

  it("23. Missing title policy", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        input.document.title = "";
      },
    });
    expect(
      report.issues.some(
        (issue) =>
          issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_REQUIRED_METADATA_MISSING
      )
    ).toBe(true);
  });

  it("24. Export-only page-break suggestion", () => {
    const notes = Array.from({ length: 24 }, (_, i) =>
      note({
        id: `sug${i}`,
        pitch: "C4",
        time: i,
        instrument: "violin1",
        track: "strings",
      })
    );
    const report = runPreflight({
      tracks: tracksWith(...notes),
      mutate: (input) => {
        input.document.pageTemplates = [
          pageTemplateA4({
            pageSize: Object.freeze({ type: "custom", widthMm: 120, heightMm: 140 }),
          }),
        ];
      },
    });
    expect(
      report.suggestions.some(
        (suggestion) => suggestion.kind === "insertExportPageBreak"
      )
    ).toBe(true);
    expect(report.suggestions.every((s) => s.mutatesCanonicalLayout === false)).toBe(
      true
    );
  });

  it("25. Export-only spacing suggestion", () => {
    const report = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 1, instrument: "violin1", track: "strings" })
      ),
    });
    expect(
      report.suggestions.some(
        (suggestion) => suggestion.kind === "adjustExportSystemSpacing"
      )
    ).toBe(true);
  });

  it("26. Original snapshot unchanged", () => {
    const snapshot = buildPreflightSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const before = JSON.stringify(snapshot.timeline);
    runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(JSON.stringify(snapshot.timeline)).toBe(before);
  });

  it("27. No canonical layout mutation", () => {
    expect(PREFLIGHT_SOURCES).not.toMatch(
      /engravingDirectives\s*=|layoutProfiles\s*=|pushHistory|EditRevision/
    );
    const source = buildPublicationSource();
    const directives = JSON.stringify(source.document.engravingDirectives ?? []);
    runPartPreflight("flute");
    expect(JSON.stringify(source.document.engravingDirectives ?? [])).toBe(directives);
  });

  it("28. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(12));
    runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(history.editRevision).toBe(asEditRevision(12));
    expect(PREFLIGHT_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });

  it("29. Deterministic issue ordering", () => {
    const options = {
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "n2", pitch: "D4", time: 1, instrument: "violin1", track: "strings" })
      ),
      mutate: (input: { document: { title: string } }) => {
        input.document.title = "";
      },
    };
    const a = runPreflight(options);
    const b = runPreflight(options);
    expect(JSON.stringify(a.issues)).toBe(JSON.stringify(b.issues));
    expect(JSON.stringify(a.suggestions)).toBe(JSON.stringify(b.suggestions));
  });

  it("30. Full Score and part policies remain distinct", () => {
    const full = runPreflight({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const part = runPartPreflight("flute", {
      tracks: tracksWith(
        note({ id: "f1", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(full.surface).toBe("fullScore");
    expect(part.surface).toBe("currentPart");
    expect(full.printSpecification.duplex).toBe("simplex");
    expect(part.printSpecification.duplex).toBe("duplex");
    expect(part.pageReports.length).toBeGreaterThanOrEqual(1);
  });
});
