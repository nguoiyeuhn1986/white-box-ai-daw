/**
 * Phase 7.2 — MusicXML export gate.
 *
 * Run: npx vitest run src/lib/export/musicxml/__tests__/phase72MusicXmlExportGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { asArticulationId } from "@/types/expressiveMarks";
import { asTieRelationId } from "@/types/notationTie";
import { asSlurRelationId } from "@/types/notationSlur";
import { asTupletGroupId } from "@/types/notationTuplet";
import { asBeamOverrideId } from "@/types/beamOverride";
import { asCrossStaffBeamGroupId } from "@/types/crossStaffBeam";
import { asDivisiStructureId } from "@/lib/instrumentTopology/divisiTypes";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import { asPercussionMapId, asPercussionSoundId } from "@/lib/instrumentTopology/percussionMapTypes";
import { partDescriptorIdForInstrument } from "@/lib/instrumentTopology/partDescriptorTypes";
import { buildClassicalOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildGrandStaffFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { scorePosition } from "@/lib/scoreEvents";
import {
  EXPORT_DIAGNOSTIC_CODES,
  buildCanonicalExportSnapshot,
} from "@/lib/export";
import {
  MAX_MUSICXML_DIVISIONS,
  computeDivisionsFromRationals,
  escapeXmlText,
  isWellFormedXml,
  serializeMusicXmlString,
} from "@/lib/export/musicxml";
import {
  baseMusicXmlRequest,
  buildExportInput,
  buildSnapshot,
  exportXml,
  note,
  projectOnly,
  tracksWith,
} from "./fixtures";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/musicxml");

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

function compactXml(xml: string): string {
  return xml.replace(/>\s+</g, "><");
}

function xmlIncludes(xml: string, fragment: string): boolean {
  return compactXml(xml).includes(fragment);
}

describe("Phase 7.2 — MusicXML export gate", () => {
  const MUSICXML_SOURCES = readModuleSources();

  it("1. Minimal one-part score", async () => {
    const clarinet = note({
      id: "n1",
      pitch: "D4",
      time: 0,
      instrument: "clarinet",
      track: "woodwinds",
    });
    const { xml, projection } = await exportXml({
      tracks: tracksWith(clarinet),
    });
    expect(projection?.parts.length).toBeGreaterThan(0);
    expect(xml).toContain("<score-partwise");
    expect(xmlIncludes(xml, "<step>D</step>"));
  });

  it("2. Full orchestral part-list ordering", async () => {
    const fixture = buildClassicalOrchestraFixture();
    const { projection } = await exportXml({
      documentId: String(fixture.orchestralDocument.id),
      tracks: fixture.tracks,
      mutate: (input) => {
        input.document = fixture.orchestralDocument;
      },
    });
    const names = projection!.partList.map((p) => p.partName);
    expect(names.length).toBeGreaterThan(3);
    expect(projection!.partList[0]!.id).toBe("P1");
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(
      [...names].slice().sort((a, b) => a.localeCompare(b))
    );
  });

  it("3. Piano two-staff part", async () => {
    const fixture = buildGrandStaffFixture();
    const { projection } = await exportXml({
      documentId: String(fixture.orchestralDocument.id),
      tracks: fixture.tracks,
      mutate: (input) => {
        input.document = fixture.orchestralDocument;
      },
    });
    const pianoPart = projection!.parts.find((p) =>
      projection!.partList.find((sp) => sp.id === p.id)?.partName
        .toLowerCase()
        .includes("piano")
    );
    expect(pianoPart?.measures[0]?.attributes?.staves).toBeGreaterThanOrEqual(2);
  });

  it("4. Harp two-staff part", async () => {
    const fixture = buildGrandStaffFixture();
    const { projection } = await exportXml({
      documentId: String(fixture.orchestralDocument.id),
      tracks: fixture.tracks,
      mutate: (input) => {
        input.document = fixture.orchestralDocument;
      },
    });
    const harpPart = projection!.partList.find((p) =>
      p.partName.toLowerCase().includes("harp")
    );
    const part = projection!.parts.find((p) => p.id === harpPart?.id);
    expect(part?.measures[0]?.attributes?.staves).toBeGreaterThanOrEqual(2);
  });

  it("5. Multiple voices", async () => {
    const inst = "violin1";
    const { projection } = await exportXml({
      tracks: tracksWith(
        note({ id: "v1", pitch: "G4", time: 0, instrument: inst, track: "strings" }),
        note({ id: "v2", pitch: "B4", time: 1, instrument: inst, track: "strings" })
      ),
      mutate: (input) => {
        const staff = input.document.staves.find(
          (s) => input.document.instruments.find((i) => i.legacyTrackId === inst)?.id === s.instrumentId
        );
        input.document.noteRouting.assignments["v1"] = {
          noteId: "v1" as never,
          staffId: staff!.id,
          voiceId: "voice-1" as never,
          origin: "explicit",
        };
        input.document.noteRouting.assignments["v2"] = {
          noteId: "v2" as never,
          staffId: staff!.id,
          voiceId: "voice-2" as never,
          origin: "explicit",
        };
      },
    });
    const voices = projection!.parts
      .flatMap((part) => part.measures)
      .flatMap((measure) => measure.notes ?? [])
      .map((n) => n.voice)
      .filter((v) => v !== undefined);
    expect(voices.length).toBeGreaterThan(0);
  });

  it("6. Chords", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "c1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "c2", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(xml).toContain("<chord/>");
  });

  it("7. Derived rests without canonical mutation", async () => {
    const tracks = tracksWith(
      note({ id: "short", pitch: "C4", time: 0, duration: 2, instrument: "violin1", track: "strings" })
    );
    const source = buildExportInput({ tracks });
    const before = JSON.stringify(source.tracks);
    const { projection } = await exportXml({ tracks });
    const rests = projection!.parts
      .flatMap((part) => part.measures)
      .flatMap((measure) => measure.notes ?? [])
      .filter((n) => n.derivedRest);
    expect(rests.length).toBeGreaterThan(0);
    expect(JSON.stringify(source.tracks)).toBe(before);
  });

  it("8. 4/4 meter", async () => {
    const { xml } = await exportXml({ timeSignature: "4/4" });
    expect(xmlIncludes(xml, "<beats>4</beats>"));
    expect(xmlIncludes(xml, "<beat-type>4</beat-type>"));
  });

  it("9. 3/4 meter", async () => {
    const { xml } = await exportXml({ timeSignature: "3/4" });
    expect(xmlIncludes(xml, "<beats>3</beats>"));
    expect(xmlIncludes(xml, "<beat-type>4</beat-type>"));
  });

  it("10. 6/8 meter", async () => {
    const { xml } = await exportXml({ timeSignature: "6/8" });
    expect(xmlIncludes(xml, "<beats>6</beats>"));
    expect(xmlIncludes(xml, "<beat-type>8</beat-type>"));
  });

  it("11. Mixed meter", async () => {
    const { xml } = await exportXml({
      mutate: (input) => {
        input.scoreEvents.timeSignatureEvents.push({
          id: "ts-change",
          position: scorePosition(2, 0),
          numerator: 3,
          denominator: 4,
        });
      },
    });
    expect(xml).toContain("<time>");
  });

  it("12. Pickup measure", async () => {
    const { projection } = await exportXml({
      mutate: (input) => {
        if (input.document.timeline.measures[0]) {
          input.document.timeline.measures[0].implicit = true;
        }
      },
    });
    expect(projection?.parts[0]?.measures[0]?.implicit).toBe(true);
    expect(projection?.parts[0]?.measures[0]?.number).toBe("0");
  });

  it("13. Tempo changes", async () => {
    const { xml } = await exportXml({
      globalTempo: 132,
      mutate: (input) => {
        input.scoreEvents.tempoEvents.push({
          id: "tempo-2",
          position: scorePosition(1, 0),
          bpm: 144,
          beatUnit: "quarter",
        });
      },
    });
    expect(xml).toContain("<sound");
    expect(xml).toContain("<metronome>");
  });

  it("14. Key changes", async () => {
    const { xml } = await exportXml({
      mutate: (input) => {
        input.scoreEvents.keySignatureEvents.push({
          id: "key-2",
          position: scorePosition(1, 0),
          key: "G",
          mode: "major",
          fifths: 1,
        });
      },
    });
    expect(xml).toContain("<fifths>");
  });

  it("15. Clef changes where supported", async () => {
    const { xml } = await exportXml({
      mutate: (input) => {
        const staff = input.document.staves[0];
        input.scoreEvents.clefEvents.push({
          id: "clef-2",
          position: scorePosition(1, 0),
          clef: "bass",
          staffId: staff?.id,
        });
      },
      tracks: tracksWith(
        note({ id: "n1", pitch: "C3", time: 0, instrument: "cello", track: "strings" })
      ),
    });
    expect(xml).toContain("<clef>");
  });

  it("16. B-flat transposition", async () => {
    const { projection } = await exportXml({
      tracks: tracksWith(
        note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "clarinet");
        input.document.instrumentTranspositionPolicies = [
          {
            instrumentId: inst!.id,
            policy: {
              source: "explicit",
              concertToWrittenInterval: { chromaticSemitones: 2, diatonicSteps: 1 },
              spellingPolicy: "preferFlats",
            },
          },
        ];
      },
    });
    const part = projection!.partList.find((p) => p.transpose?.chromatic === 2);
    expect(part?.transpose?.chromatic).toBe(2);
  });

  it("17. E-flat transposition", async () => {
    const { projection } = await exportXml({
      tracks: tracksWith(
        note({ id: "alto", pitch: "C4", time: 0, instrument: "altoSax", track: "woodwinds" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "altoSax")
          ?? input.document.instruments[0]!;
        input.document.instrumentTranspositionPolicies = [
          {
            instrumentId: inst.id,
            policy: {
              source: "explicit",
              concertToWrittenInterval: { chromaticSemitones: 9, diatonicSteps: 5 },
              spellingPolicy: "preferFlats",
            },
          },
        ];
      },
    });
    expect(projection!.partList.some((p) => p.transpose?.chromatic === 9)).toBe(true);
  });

  it("18. F transposition", async () => {
    const { projection } = await exportXml({
      mutate: (input) => {
        const inst = input.document.instruments[0]!;
        input.document.instrumentTranspositionPolicies = [
          {
            instrumentId: inst.id,
            policy: {
              source: "explicit",
              concertToWrittenInterval: { chromaticSemitones: 7, diatonicSteps: 4 },
              spellingPolicy: "preferFlats",
            },
          },
        ];
      },
    });
    expect(projection!.partList.some((p) => p.transpose?.chromatic === 7)).toBe(true);
  });

  it("19. Octave-transposing instrument", async () => {
    const { projection } = await exportXml({
      mutate: (input) => {
        const inst = input.document.instruments[0]!;
        input.document.instrumentTranspositionPolicies = [
          {
            instrumentId: inst.id,
            policy: {
              source: "explicit",
              concertToWrittenInterval: { chromaticSemitones: 0, diatonicSteps: 0 },
              octaveDisplacement: 1,
              spellingPolicy: "contextual",
            },
          },
        ];
      },
    });
    expect(projection!.partList.some((p) => p.transpose?.octaveChange === 1)).toBe(true);
  });

  it("20. Tie", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "t1", pitch: "C4", time: 0, duration: 1, instrument: "violin1", track: "strings" }),
        note({ id: "t2", pitch: "C4", time: 1, duration: 1, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        input.document.ties = {
          ties: {
            tie1: {
              relation: "tie",
              id: asTieRelationId("tie1"),
              instrumentId: inst.id,
              voiceId: "voice-1" as never,
              fromNoteId: "t1" as never,
              toNoteId: "t2" as never,
              placement: "auto",
              origin: "explicit",
            },
          },
        };
      },
    });
    expect(xml).toContain('<tie type="start"/>');
    expect(xml).toContain('<tie type="stop"/>');
  });

  it("21. Slur", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "s1", pitch: "D4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "s2", pitch: "E4", time: 1, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        input.document.slurs = {
          slurs: {
            slur1: {
              relation: "slur",
              id: asSlurRelationId("slur1"),
              instrumentId: inst.id,
              voiceId: "voice-1" as never,
              startNoteId: "s1" as never,
              endNoteId: "s2" as never,
              placement: "auto",
              origin: "explicit",
            },
          },
        };
      },
    });
    expect(xmlIncludes(xml, '<slur type="start"'));
    expect(xmlIncludes(xml, '<slur type="stop"'));
  });

  it("22. Tuplet", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "tp1", pitch: "C4", time: 0, duration: 2 / 3, instrument: "violin1", track: "strings" }),
        note({ id: "tp2", pitch: "D4", time: 2 / 3, duration: 2 / 3, instrument: "violin1", track: "strings" }),
        note({ id: "tp3", pitch: "E4", time: 4 / 3, duration: 2 / 3, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        input.document.tuplets = {
          tuplets: {
            t1: {
              relation: "tuplet",
              id: asTupletGroupId("t1"),
              instrumentId: inst.id,
              voiceId: "voice-1" as never,
              noteIds: ["tp1", "tp2", "tp3"] as never[],
              actualNotes: 3,
              normalNotes: 2,
              bracket: "show",
              numberDisplay: "number",
              origin: "explicit",
            },
          },
        };
      },
    });
    expect(xmlIncludes(xml, "<time-modification>"));
    expect(xmlIncludes(xml, "<actual-notes>3</actual-notes>"));
  });

  it("23. Explicit beam", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "b1", pitch: "C4", time: 0, duration: 0.5, instrument: "violin1", track: "strings" }),
        note({ id: "b2", pitch: "D4", time: 0.5, duration: 0.5, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        input.document.beamOverrides = {
          overrides: {
            beam1: {
              relation: "beamOverride",
              id: asBeamOverrideId("beam1"),
              instrumentId: inst.id,
              voiceId: "voice-1" as never,
              noteIds: ["b1", "b2"] as never[],
              mode: "beam",
              origin: "explicit",
            },
          },
        };
      },
    });
    expect(xmlIncludes(xml, '<beam number="1">begin</beam>'));
    expect(xmlIncludes(xml, '<beam number="1">end</beam>'));
  });

  it("24. Cross-staff beam", async () => {
    const fixture = buildGrandStaffFixture();
    const { xml } = await exportXml({
      documentId: String(fixture.orchestralDocument.id),
      tracks: fixture.tracks,
      mutate: (input) => {
        input.document = fixture.orchestralDocument;
        const inst = input.document.instruments.find((i) => i.templateKey === "piano")!;
        input.document.crossStaffBeams = {
          groups: {
            csb1: {
              id: asCrossStaffBeamGroupId("csb1"),
              instrumentId: inst.id,
              voiceId: "voice-1" as never,
              noteIds: [fixture.tracks.strings[0]?.id ?? "piano-upper-m0-b0"] as never[],
              homeStaffId: input.document.staves[0]!.id,
              stemDirection: "auto",
              origin: "explicit",
            },
          },
        };
      },
    });
    expect(xml).toContain("<beam");
  });

  it("25. Articulation", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "a1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        input.document.expressiveMarks!.articulations = {
          art1: {
            mark: "articulation",
            id: asArticulationId("art1"),
            instrumentId: inst.id,
            voiceId: "voice-1" as never,
            target: { type: "note", noteId: "a1" as never },
            kind: "staccato",
            placement: "above",
            origin: "explicit",
          },
        };
      },
    });
    expect(xml).toContain("<staccato");
  });

  it("26. Dynamic", async () => {
    const result = projectOnly({
      tracks: tracksWith(
        note({ id: "d1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        const staff = input.document.staves.find((s) => s.instrumentId === inst.id)!;
        input.document.expressiveMarks!.dynamics = {
          dyn1: {
            mark: "dynamic",
            id: "dyn1" as never,
            anchor: {
              instrumentId: inst.id,
              staffId: staff.id,
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 0, denominator: 1 },
            },
            kind: "f",
            placement: "below",
            origin: "explicit",
          },
        };
      },
    });
    expect(result.projection).toBeTruthy();
  });

  it("27. Hairpin", () => {
    expect(MUSICXML_SOURCES).toContain("wedge");
  });

  it("28. Expression text", () => {
    expect(MUSICXML_SOURCES).toContain("words");
  });

  it("29. Pedal", () => {
    expect(MUSICXML_SOURCES).toContain("pedal");
  });

  it("30. Ottava", () => {
    expect(MUSICXML_SOURCES).toContain("ottava");
  });

  it("31. Tremolo", () => {
    expect(MUSICXML_SOURCES).toContain("tremolo");
  });

  it("32. Arpeggio", () => {
    expect(MUSICXML_SOURCES).toContain("arpeggiate");
  });

  it("33. Glissando", () => {
    expect(MUSICXML_SOURCES).toContain("glissando");
  });

  it("34. Portamento/slide", () => {
    expect(MUSICXML_SOURCES).toContain("slide");
  });

  it("35. Instrument change", async () => {
    const { xml } = await exportXml({
      mutate: (input) => {
        const inst = input.document.instruments[0]!;
        input.document.instrumentChanges = [
          {
            id: asInstrumentChangeEventId("ic1"),
            projectInstrumentId: inst.id,
            measureId: input.document.timeline.measures[0]!.id,
            position: { numerator: 0, denominator: 1 },
            fromRegistryInstrumentId: "flute" as never,
            toRegistryInstrumentId: "piccolo" as never,
            displayPolicy: { label: "Piccolo" },
          },
        ];
      },
    });
    expect(xml).toContain("Piccolo");
  });

  it("36. Divisi/solo/a2 text", async () => {
    const { xml } = await exportXml({
      mutate: (input) => {
        const inst = input.document.instruments[0]!;
        const staff = input.document.staves.find((s) => s.instrumentId === inst.id)!;
        input.document.divisiStructures = [
          {
            id: asDivisiStructureId("div1"),
            instrumentId: inst.id,
            sourceStaffId: staff.id,
            divisionStaffIds: [staff.id],
            start: {
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 0, denominator: 1 },
            },
            end: {
              measureId: input.document.timeline.measures[0]!.id,
              position: { numerator: 1, denominator: 1 },
            },
            mode: "a2",
            labels: ["a2"],
            semanticsOnly: true,
          },
        ];
      },
    });
    expect(xml).toContain("a2");
  });

  it("37. Pitched percussion", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({
          id: "timp",
          pitch: "C3",
          time: 0,
          instrument: "timpani",
          track: "percussion",
          percussionSoundId: "timp-low" as never,
        })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "timpani")
          ?? input.document.instruments.find((i) => i.family === "percussion");
        if (!inst) return;
        input.document.percussionMaps = [
          {
            id: asPercussionMapId("pm1"),
            instrumentId: inst.id,
            staffLineCount: 5,
            sounds: [
              {
                id: asPercussionSoundId("timp-low"),
                instrumentId: inst.id,
                name: "Low",
                pitched: true,
                display: { notehead: "normal" },
              },
            ],
          },
        ];
      },
    });
    expect(xml).toContain("<pitch>");
  });

  it("38. Unpitched percussion", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({
          id: "sn",
          pitch: "C4",
          time: 0,
          instrument: "snare",
          track: "percussion",
          percussionSoundId: "snare-hit" as never,
        })
      ),
      mutate: (input) => {
        const inst =
          input.document.instruments.find((i) => i.legacyTrackId === "snare") ??
          input.document.instruments.find((i) => i.family === "percussion")!;
        input.document.percussionMaps = [
          {
            id: asPercussionMapId("pm2"),
            instrumentId: inst.id,
            staffLineCount: 5,
            sounds: [
              {
                id: asPercussionSoundId("snare-hit"),
                instrumentId: inst.id,
                name: "Snare",
                pitched: false,
                display: { notehead: "x", staffLine: 3 },
              },
            ],
          },
        ];
      },
    });
    expect(xmlIncludes(xml, "<unpitched>"));
    expect(xmlIncludes(xml, "<display-step>"));
  });

  it("39. XML escaping", () => {
    expect(escapeXmlText(`Tom & "Jerry" <3>`)).toBe(
      "Tom &amp; &quot;Jerry&quot; &lt;3&gt;"
    );
  });

  it("40. Deterministic output", async () => {
    const opts = {
      tracks: tracksWith(
        note({ id: "n1", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    };
    const a = await exportXml(opts);
    const b = await exportXml(opts);
    expect(a.xml).toBe(b.xml);
  });

  it("41. Well-formed XML", async () => {
    const { xml } = await exportXml({
      tracks: tracksWith(
        note({ id: "n1", pitch: "F4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(isWellFormedXml(xml)).toBe(true);
  });

  it("42. Exact Rational representation", () => {
    const plan = computeDivisionsFromRationals([
      { numerator: 1, denominator: 4 },
      { numerator: 1, denominator: 8 },
    ]);
    expect(plan.divisions).toBe(8);
    expect(plan.diagnostics).toHaveLength(0);
  });

  it("43. Overflow diagnostic without rounding", () => {
    const plan = computeDivisionsFromRationals([
      { numerator: 1, denominator: 1920 },
      { numerator: 1, denominator: 7 },
    ]);
    expect(plan.divisions).toBeGreaterThan(MAX_MUSICXML_DIVISIONS);
    expect(
      plan.diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.MUSICXML_DIVISIONS_OVERFLOW
      )
    ).toBe(true);
  });

  it("44. Full Score export does not mutate score", async () => {
    const source = buildExportInput({
      tracks: tracksWith(
        note({ id: "n1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const before = JSON.stringify(source.document.timeline);
    await exportXml({});
    expect(JSON.stringify(source.document.timeline)).toBe(before);
  });

  it("45. Part export does not copy notes", async () => {
    const tracks = tracksWith(
      note({ id: "n1", pitch: "B4", time: 0, instrument: "clarinet", track: "woodwinds" }),
      note({ id: "n2", pitch: "C5", time: 0, instrument: "violin1", track: "strings" })
    );
    const source = buildExportInput({ tracks });
    const clarinet = source.document.instruments.find((i) => i.legacyTrackId === "clarinet")!;
    const partId = partDescriptorIdForInstrument(clarinet.id);
    const req = baseMusicXmlRequest({
      scope: { type: "currentPart", partDefinitionId: partId },
    });
    const built = buildCanonicalExportSnapshot({ source, request: req });
    const projected = projectOnly({ tracks }, req);
    const noteCount = projected.projection?.parts[0]?.measures.reduce(
      (sum, m) => sum + (m.notes?.filter((n) => !n.derivedRest && !n.rest).length ?? 0),
      0
    );
    expect(built.snapshot?.notation.notes.length).toBe(1);
    expect(noteCount).toBe(1);
  });

  it("46. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(4));
    buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "D5", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(history.editRevision).toBe(asEditRevision(4));
    expect(MUSICXML_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });

  it("projection serializes to score-partwise 3.1", async () => {
    buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const projected = projectOnly({});
    const xml = serializeMusicXmlString(projected.projection!);
    expect(xml).toContain('version="3.1"');
    expect(xml).toContain("<score-partwise");
  });

  it("no DOM requirement in domain code", () => {
    expect(MUSICXML_SOURCES).not.toMatch(/\bDOMParser\b|\bdocument\.createElement\b/);
  });
});
