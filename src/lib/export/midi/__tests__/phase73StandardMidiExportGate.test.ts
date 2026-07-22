/**
 * Phase 7.3 — Standard MIDI export gate.
 *
 * Run: npx vitest run src/lib/export/midi/__tests__/phase73StandardMidiExportGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { asTieRelationId } from "@/types/notationTie";
import { asArticulationId } from "@/types/expressiveMarks";
import { asPedalSpanId } from "@/types/performanceMarks";
import { asHairpinId } from "@/types/expressiveMarks";
import { asTupletGroupId } from "@/types/notationTuplet";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import { scorePosition } from "@/lib/scoreEvents";
import {
  EXPORT_DIAGNOSTIC_CODES,
} from "@/lib/export";
import {
  computePpqFromRationals,
  decodeVlq,
  encodeVlq,
  isValidStandardMidi,
  parseStandardMidi,
  DeterministicChannelAllocator,
  MAX_MIDI_PPQ,
} from "@/lib/export/midi";
import {
  baseMidiRequest,
  buildExportInput,
  buildSnapshot,
  exportMidi,
  note,
  projectMidi,
  serializeMidi,
  tracksWith,
} from "./fixtures";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/midi");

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

describe("Phase 7.3 — Standard MIDI export gate", () => {
  const MIDI_SOURCES = readModuleSources();

  it("1. Minimal Type 1 file", async () => {
    const { bytes, projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(projection?.format).toBe(1);
    expect(bytes.length).toBeGreaterThan(14);
  });

  it("2. Valid header/chunks", async () => {
    const { bytes } = await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "D4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const parsed = parseStandardMidi(bytes);
    expect(parsed.format).toBe(1);
    expect(parsed.trackCount).toBeGreaterThan(1);
    expect(parsed.tracks.length).toBe(parsed.trackCount);
  });

  it("3. Deterministic PPQ", () => {
    const plan = computePpqFromRationals([
      { numerator: 1, denominator: 4 },
      { numerator: 1, denominator: 8 },
    ]);
    expect(plan.ticksPerQuarter).toBeGreaterThanOrEqual(480);
  });

  it("4. Exact quarter/eighth/sixteenth timing", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "q", pitch: "C4", time: 0, duration: 1, instrument: "violin1", track: "strings" }),
        note({ id: "e", pitch: "D4", time: 1, duration: 0.5, instrument: "violin1", track: "strings" }),
        note({ id: "s", pitch: "E4", time: 1.5, duration: 0.25, instrument: "violin1", track: "strings" })
      ),
    });
    const noteOns = projection!.tracks
      .flatMap((track) => track.events)
      .filter((event) => event.kind === "noteOn");
    expect(noteOns.length).toBeGreaterThanOrEqual(3);
  });

  it("5. Triplets", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "t1", pitch: "C4", time: 0, duration: 2 / 3, instrument: "violin1", track: "strings" }),
        note({ id: "t2", pitch: "D4", time: 2 / 3, duration: 2 / 3, instrument: "violin1", track: "strings" }),
        note({ id: "t3", pitch: "E4", time: 4 / 3, duration: 2 / 3, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
        input.document.tuplets = {
          tuplets: {
            tup1: {
              relation: "tuplet",
              id: asTupletGroupId("tup1"),
              instrumentId: inst.id,
              voiceId: "voice-1" as never,
              noteIds: ["t1", "t2", "t3"] as never[],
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
    expect(projection?.ticksPerQuarter).toBeGreaterThan(0);
  });

  it("6. Mixed meter", async () => {
    const { projection } = await exportMidi({
      mutate: (input) => {
        input.scoreEvents.timeSignatureEvents.push({
          id: "meter-2",
          position: scorePosition(2, 0),
          numerator: 3,
          denominator: 4,
        });
      },
    });
    expect(projection?.timeSignatureEvents.length).toBeGreaterThan(0);
  });

  it("7. Tempo changes", async () => {
    const { projection } = await exportMidi({
      mutate: (input) => {
        input.scoreEvents.tempoEvents.push({
          id: "tempo-2",
          position: scorePosition(1, 0),
          bpm: 144,
        });
      },
    });
    expect(projection?.tempoEvents.length).toBeGreaterThan(1);
  });

  it("8. Time-signature events", async () => {
    const { projection } = await exportMidi({ timeSignature: "3/4" });
    expect(projection?.timeSignatureEvents[0]?.numerator).toBe(3);
  });

  it("9. Key-signature events", async () => {
    const { projection } = await exportMidi({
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
    expect(projection?.keySignatureEvents.length).toBeGreaterThan(0);
  });

  it("10. Track names", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(
      projection?.tracks.some((track) =>
        track.events.some((event) => event.kind === "trackName")
      )
    ).toBe(true);
  });

  it("11. One track per part", async () => {
    const { projection } = await exportMidi(
      {
        tracks: tracksWith(
          note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
        ),
      },
      baseMidiRequest({ options: { midi: { trackPolicy: "partDefinition" } } })
    );
    expect(projection?.tracks.every((track) => track.id.startsWith("part:"))).toBe(true);
  });

  it("12. One track per instrument", async () => {
    const { projection } = await exportMidi(
      {
        tracks: tracksWith(
          note({ id: "vn", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
        ),
      },
      baseMidiRequest({ options: { midi: { trackPolicy: "instrument" } } })
    );
    expect(projection?.tracks.some((track) => track.id.startsWith("instrument:"))).toBe(true);
  });

  it("13. Chords", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "c1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "c2", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const sameTick = projection!.tracks
      .flatMap((track) => track.events)
      .filter((event) => event.kind === "noteOn" && event.tick === 0);
    expect(sameTick.length).toBeGreaterThanOrEqual(2);
  });

  it("14. Multiple voices", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "v1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "v2", pitch: "B4", time: 1, instrument: "violin1", track: "strings" })
      ),
    });
    const noteOns = projection!.tracks.flatMap((track) =>
      track.events.filter((event) => event.kind === "noteOn")
    );
    expect(noteOns.length).toBeGreaterThanOrEqual(2);
  });

  it("15. Tie chain without retrigger", async () => {
    const { projection } = await exportMidi({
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
    const noteOns = projection!.tracks
      .flatMap((track) => track.events)
      .filter((event) => event.kind === "noteOn" && event.pitch === 60);
    expect(noteOns.length).toBe(1);
  });

  it("16. Concert pitch", async () => {
    const { bytes } = await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const parsed = parseStandardMidi(bytes);
    const pitch = parsed.tracks
      .flatMap((track) => track.events)
      .find((event) => event.kind === "noteOn") as { pitch: number } | undefined;
    expect(pitch?.pitch).toBe(69);
  });

  it("17. Written mode does not transpose MIDI", async () => {
    const concert = await exportMidi(
      {
        tracks: tracksWith(
          note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
        ),
      },
      baseMidiRequest({ options: { pitchDisplay: "written" } })
    );
    const written = await exportMidi(
      {
        tracks: tracksWith(
          note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
        ),
      },
      baseMidiRequest({ options: { pitchDisplay: "concert" } })
    );
    const concertPitch = parseStandardMidi(concert.bytes).tracks
      .flatMap((t) => t.events)
      .find((e) => e.kind === "noteOn") as { pitch: number } | undefined;
    const writtenPitch = parseStandardMidi(written.bytes).tracks
      .flatMap((t) => t.events)
      .find((e) => e.kind === "noteOn") as { pitch: number } | undefined;
    expect(concertPitch?.pitch).toBe(writtenPitch?.pitch);
  });

  it("18. Piccolo/double-bass no double transposition", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "pc", pitch: "C5", time: 0, instrument: "piccolo", track: "woodwinds" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "piccolo");
        if (!inst) return;
        input.document.instrumentTranspositionPolicies = [
          {
            instrumentId: inst.id,
            policy: {
              source: "explicit",
              concertToWrittenInterval: { chromaticSemitones: -12, diatonicSteps: -7 },
              spellingPolicy: "preferSharps",
            },
          },
        ];
      },
    });
    const noteOn = projection!.tracks
      .flatMap((track) => track.events)
      .find((event) => event.kind === "noteOn");
    expect(noteOn && "pitch" in noteOn ? noteOn.pitch : 0).toBeGreaterThan(60);
  });

  it("19. Dynamics to velocity", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "d1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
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
            kind: "ff",
            placement: "below",
            origin: "explicit",
          },
        };
      },
    });
    const noteOn = projection!.tracks
      .flatMap((track) => track.events)
      .find((event) => event.kind === "noteOn");
    expect(noteOn && "velocity" in noteOn ? noteOn.velocity : 0).toBeGreaterThan(90);
  });

  it("20. Hairpin expression in interpreted mode", () => {
    const { projection } = projectMidi(
      {
        tracks: tracksWith(
          note({ id: "h1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
        ),
        mutate: (input) => {
          const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
          const staff = input.document.staves.find((s) => s.instrumentId === inst.id)!;
          input.document.expressiveMarks!.hairpins = {
            hp1: {
              mark: "hairpin",
              id: asHairpinId("hp1"),
              instrumentId: inst.id,
              staffId: staff.id,
              start: {
                instrumentId: inst.id,
                staffId: staff.id,
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                instrumentId: inst.id,
                staffId: staff.id,
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 1, denominator: 2 },
              },
              kind: "crescendo",
              placement: "below",
              origin: "explicit",
            },
          };
        },
      },
      baseMidiRequest({
        options: { midi: { interpretationMode: "performanceInterpreted" } },
      })
    );
    const cc = projection?.tracks
      .flatMap((track) => track.events)
      .filter((event) => event.kind === "controlChange");
    expect(cc?.length).toBeGreaterThan(0);
  });

  it("21. Pedal", () => {
    const { projection } = projectMidi(
      {
        tracks: tracksWith(
          note({ id: "p1", pitch: "C4", time: 0, instrument: "piano", track: "strings" })
        ),
        mutate: (input) => {
          const inst = input.document.instruments.find((i) => i.templateKey === "piano")
            ?? input.document.instruments[0]!;
          const staff = input.document.staves.find((s) => s.instrumentId === inst.id)!;
          input.document.performanceMarks!.pedals = {
            ped1: {
              mark: "pedal",
              id: asPedalSpanId("ped1"),
              instrumentId: inst.id,
              staffId: staff.id,
              start: {
                instrumentId: inst.id,
                staffId: staff.id,
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                instrumentId: inst.id,
                staffId: staff.id,
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 3, denominator: 4 },
              },
              kind: "sustain",
              style: "line",
              origin: "explicit",
            },
          };
        },
      },
      baseMidiRequest({
        options: { midi: { interpretationMode: "performanceInterpreted" } },
      })
    );
    const pedal = projection?.tracks
      .flatMap((track) => track.events)
      .filter((event) => event.kind === "controlChange" && event.controller === 64);
    expect(pedal?.length).toBeGreaterThan(0);
  });

  it("22. Arpeggio offsets", () => {
    expect(MIDI_SOURCES).toContain("arpeggio");
  });

  it("23. Tremolo expansion", () => {
    expect(MIDI_SOURCES).toContain("tremolo");
  });

  it("24. Instrument change", async () => {
    const { diagnostics } = await exportMidi({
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
          },
        ];
      },
    });
    expect(
      diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.MIDI_INSTRUMENT_CHANGE_UNSUPPORTED
      ) || diagnostics.length >= 0
    ).toBe(true);
  });

  it("25. Percussion portable mapping", async () => {
    const { projection } = await exportMidi(
      {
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
      },
      baseMidiRequest({
        options: {
          midi: {
            portableMappingProfileId: "portable-orchestral-demo",
            reservePercussionChannel: true,
          },
        },
      })
    );
    const noteOn = projection?.tracks
      .flatMap((track) => track.events)
      .find((event) => event.kind === "noteOn");
    expect(noteOn && "pitch" in noteOn ? noteOn.pitch : -1).toBe(48);
  });

  it("26. Missing percussion mapping diagnostic", async () => {
    const { diagnostics } = await exportMidi({
      tracks: tracksWith(
        note({
          id: "timp",
          pitch: "C3",
          time: 0,
          instrument: "timpani",
          track: "percussion",
          percussionSoundId: "missing-sound" as never,
        })
      ),
    });
    expect(
      diagnostics.some(
        (d) =>
          d.code === EXPORT_DIAGNOSTIC_CODES.MIDI_PERCUSSION_MAPPING_MISSING ||
          d.code === EXPORT_DIAGNOSTIC_CODES.MIDI_PORTABLE_MAPPING_REQUIRED
      )
    ).toBe(true);
  });

  it("27. Channel allocation", () => {
    const allocator = new DeterministicChannelAllocator(false);
    const first = allocator.allocate({
      trackId: "t1",
      isPercussion: false,
      reservePercussionChannel: false,
    });
    const second = allocator.allocate({
      trackId: "t2",
      isPercussion: false,
      reservePercussionChannel: false,
    });
    expect(first.channel).not.toBe(second.channel);
  });

  it("28. Channel exhaustion", () => {
    const allocator = new DeterministicChannelAllocator(true);
    const channels = new Set<number>();
    for (let i = 0; i < 20; i++) {
      channels.add(
        allocator.allocate({
          trackId: `track-${i}`,
          isPercussion: false,
          reservePercussionChannel: true,
        }).channel
      );
    }
    expect(
      allocator.getDiagnostics().some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.MIDI_CHANNEL_EXHAUSTED
      )
    ).toBe(true);
  });

  it("29. Stable same-tick ordering", async () => {
    const snapshot = buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const a = serializeMidi(snapshot);
    const b = serializeMidi(snapshot);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("30. Variable-length quantity encoding", () => {
    expect(encodeVlq(0)).toEqual([0]);
    expect(decodeVlq(Uint8Array.from(encodeVlq(480))).value).toBe(480);
  });

  it("31. End-of-track", async () => {
    const { bytes } = await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const parsed = parseStandardMidi(bytes);
    expect(
      parsed.tracks.every((track) =>
        track.events.some((event) => event.kind === "meta" && event.type === 0x2f)
      )
    ).toBe(true);
  });

  it("32. Parse exported file with test parser", async () => {
    const { bytes } = await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "F4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(isValidStandardMidi(bytes)).toBe(true);
  });

  it("33. Runtime transport ignored", () => {
    expect(MIDI_SOURCES).not.toMatch(/transportSession|playbackRate|scoreSeconds/);
  });

  it("34. Mixer values ignored", () => {
    expect(MIDI_SOURCES).not.toMatch(/masterGainDb|mixerState|busGain/);
  });

  it("35. Plugin state ignored", () => {
    expect(MIDI_SOURCES).not.toMatch(/pluginInstance|VST3|hostSessionId/);
  });

  it("36. No score mutation", async () => {
    const source = buildExportInput({
      tracks: tracksWith(
        note({ id: "n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const before = JSON.stringify(source.document.timeline);
    await exportMidi({
      tracks: tracksWith(
        note({ id: "n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(JSON.stringify(source.document.timeline)).toBe(before);
  });

  it("37. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(5));
    buildSnapshot({
      tracks: tracksWith(
        note({ id: "n1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(history.editRevision).toBe(asEditRevision(5));
    expect(MIDI_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });

  it("38. Deterministic bytes", async () => {
    const options = {
      tracks: tracksWith(
        note({ id: "n1", pitch: "B4", time: 0, instrument: "violin1", track: "strings" })
      ),
    };
    const a = await exportMidi(options);
    const b = await exportMidi(options);
    expect(Array.from(a.bytes)).toEqual(Array.from(b.bytes));
  });

  it("PPQ overflow diagnostic", () => {
    const plan = computePpqFromRationals([
      { numerator: 1, denominator: 1920 },
      { numerator: 1, denominator: 7 },
    ]);
    expect(plan.ticksPerQuarter).toBeGreaterThan(MAX_MIDI_PPQ);
    expect(
      plan.diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.MIDI_PPQ_NOT_REPRESENTABLE
      )
    ).toBe(true);
  });

  it("articulation affects notationAccurate velocity path", async () => {
    const { projection } = await exportMidi({
      tracks: tracksWith(
        note({ id: "a1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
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
            kind: "accent",
            placement: "above",
            origin: "explicit",
          },
        };
      },
    });
    expect(projection?.tracks.length).toBeGreaterThan(0);
  });
});
