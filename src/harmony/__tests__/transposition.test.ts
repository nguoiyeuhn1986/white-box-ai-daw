import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  UniversalTranspositionEngine,
  type MusicalModel,
} from "@/harmony";

function sampleModel(key = "C"): MusicalModel {
  return {
    key,
    tracks: {
      strings: [
        createNote({
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "violin",
          staffClef: "treble",
          writtenDuration: "q",
          dotted: true,
          dynamic: "mf",
        }),
        createNote({
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time: 1,
          instrument: "violin",
        }),
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 80,
          time: 2,
          instrument: "violin",
        }),
      ],
      woodwinds: [
        createNote({
          pitch: "F4",
          duration: 2,
          velocity: 70,
          time: 0,
          instrument: "flute",
        }),
      ],
      brass: [],
      percussion: [
        createNote({
          pitch: "kick",
          duration: 1,
          velocity: 100,
          time: 0,
          instrument: "drum",
        }),
      ],
    },
    measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
    progression: {
      romans: ["I", "IV", "V", "I"],
      chords: ["C", "F", "G", "C"],
      length: 4,
    },
    cadence: {
      type: "authentic",
      label: "Major authentic (V → I)",
      degrees: ["V", "I"],
      chords: ["V", "I"],
    },
    harmonization: {
      soprano: [
        createNote({
          pitch: "C5",
          duration: 1,
          velocity: 90,
          time: 0,
          instrument: "choir",
        }),
      ],
      alto: [
        createNote({
          pitch: "G4",
          duration: 1,
          velocity: 75,
          time: 0,
          instrument: "choir",
        }),
      ],
      tenor: [
        createNote({
          pitch: "E4",
          duration: 1,
          velocity: 70,
          time: 0,
          instrument: "choir",
        }),
      ],
      bass: [
        createNote({
          pitch: "C3",
          duration: 1,
          velocity: 85,
          time: 0,
          instrument: "bass",
        }),
      ],
      chords: ["I"],
    },
    voiceLeading: {
      voices: {
        soprano: [
          createNote({
            pitch: "D5",
            duration: 1,
            velocity: 90,
            time: 0,
            instrument: "choir",
          }),
        ],
        alto: [],
        tenor: [],
        bass: [],
        chords: ["ii"],
      },
      hints: ["Giữ quãng cộng hưởng nhỏ giữa các giọng nội bộ."],
    },
    harmonicTimeline: {
      homeKey: "C",
      measureCount: 4,
      cells: [
        { measure: 0, chord: "C", impliedKey: "C" },
        { measure: 1, chord: "F", impliedKey: "C" },
        { measure: 2, chord: "G7", impliedKey: "C" },
        { measure: 3, chord: "C", impliedKey: "C" },
      ],
      events: [
        {
          measure: 3,
          type: "cadence",
          label: "Authentic",
          detail: "V–I in C",
        },
        {
          measure: 0,
          type: "key_change",
          label: "Home",
          detail: "Key C",
        },
      ],
    },
    clipboard: [
      createNote({
        pitch: "A4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "violin",
      }),
    ],
  };
}

describe("Phase H7 — UniversalTranspositionEngine", () => {
  const engine = new UniversalTranspositionEngine();

  describe("semitoneShift & normalizeKey", () => {
    it("C → G = +7", () => {
      expect(engine.semitoneShift("C", "G")).toBe(7);
    });

    it("C → F = +5", () => {
      expect(engine.semitoneShift("C", "F")).toBe(5);
    });

    it("G → C = +5 (mod 12)", () => {
      expect(engine.semitoneShift("G", "C")).toBe(5);
    });

    it("C → Cm = 0 (cùng tonic)", () => {
      expect(engine.semitoneShift("C", "Cm")).toBe(0);
    });

    it("normalizeKey chuẩn hóa spelling", () => {
      expect(engine.normalizeKey("Am")).toBe("Am");
      expect(engine.normalizeKey("G")).toBe("G");
    });
  });

  describe("transposePitch — enharmonic spelling", () => {
    it("C4 +7 → G4 trong key G", () => {
      expect(engine.transposePitch("C4", 7, "G")).toBe("G4");
    });

    it("Ab3 +4 → C4 (enharmonic theo key đích)", () => {
      const result = engine.transposePitch("Ab3", 4, "Cb");
      expect(result).toBe("C4");
    });

    it("giữ nguyên pitch không hợp lệ", () => {
      expect(engine.transposePitch("kick", 7, "G")).toBe("kick");
    });
  });

  describe("transposeNote — giữ notation metadata", () => {
    it("chỉ đổi pitch, giữ writtenDuration/staffClef/dynamic", () => {
      const note = createNote({
        pitch: "C4",
        duration: 2,
        velocity: 80,
        time: 4,
        instrument: "violin",
        staffClef: "treble",
        writtenDuration: "h",
        dotted: true,
        dynamic: "pp",
      });
      const out = engine.transposeNote(note, 7, "G");
      expect(out.pitch).toBe("G4");
      expect(out.duration).toBe(2);
      expect(out.time).toBe(4);
      expect(out.staffClef).toBe("treble");
      expect(out.writtenDuration).toBe("h");
      expect(out.dotted).toBe(true);
      expect(out.dynamic).toBe("pp");
      expect(out.id).toBe(note.id);
    });
  });

  describe("transposeChordSymbol", () => {
    it("C → G: F → C", () => {
      expect(engine.transposeChordSymbol("F", "C", "G")).toBe("C");
    });

    it("C → G: G → D", () => {
      expect(engine.transposeChordSymbol("G", "C", "G")).toBe("D");
    });

    it("C → G: G7 → D7", () => {
      expect(engine.transposeChordSymbol("G7", "C", "G")).toBe("D7");
    });

    it("C → G: Am → Em", () => {
      expect(engine.transposeChordSymbol("Am", "C", "G")).toBe("Em");
    });

    it("C → F: Ab → Db (bVI giữ chức năng)", () => {
      expect(engine.transposeChordSymbol("Ab", "C", "F")).toBe("Db");
    });

    it("fallback root transpose khi symbol lạ", () => {
      expect(engine.transposeChordSymbol("X", "C", "G")).toBe("X");
    });
  });

  describe("transposeMeasureChords", () => {
    it("map tất cả ô nhịp", () => {
      const out = engine.transposeMeasureChords(
        { 0: "C", 2: "G" },
        "C",
        "G"
      );
      expect(out[0]).toBe("G");
      expect(out[2]).toBe("D");
    });
  });

  describe("transposeProgression & transposeCadence", () => {
    it("romans giữ nguyên, chords resolve key mới", () => {
      const prog = engine.transposeProgression(
        { romans: ["I", "IV", "V", "I"], chords: ["C", "F", "G", "C"], length: 4 },
        "G"
      );
      expect(prog.romans).toEqual(["I", "IV", "V", "I"]);
      expect(prog.chords).toEqual(["G", "C", "D", "G"]);
    });

    it("cadence romans không đổi", () => {
      const cad = engine.transposeCadence(
        {
          type: "authentic",
          label: "V → I",
          degrees: ["V", "I"],
          chords: ["V", "I"],
        },
        "G"
      );
      expect(cad.chords).toEqual(["V", "I"]);
      expect(cad.degrees).toEqual(["V", "I"]);
    });
  });

  describe("transposeHarmonization & voiceLeading", () => {
    it("transpose SATB pitches, romans giữ nguyên", () => {
      const harm = engine.transposeHarmonization(
        {
          soprano: [createNote({ pitch: "C5", duration: 1, velocity: 80, time: 0, instrument: "choir" })],
          alto: [createNote({ pitch: "E4", duration: 1, velocity: 70, time: 0, instrument: "choir" })],
          tenor: [],
          bass: [],
          chords: ["I", "V"],
        },
        7,
        "C",
        "G"
      );
      expect(harm.soprano[0].pitch).toBe("G5");
      expect(harm.alto[0].pitch).toBe("B4");
      expect(harm.chords).toEqual(["I", "V"]);
    });

    it("voiceLeading giữ hints, transpose voices", () => {
      const vl = engine.transposeVoiceLeading(
        {
          voices: {
            soprano: [createNote({ pitch: "D5", duration: 1, velocity: 80, time: 0, instrument: "choir" })],
            alto: [],
            tenor: [],
            bass: [],
            chords: ["ii"],
          },
          hints: ["Parallel fifths avoided."],
        },
        7,
        "C",
        "G"
      );
      expect(vl.voices.soprano[0].pitch).toBe("A5");
      expect(vl.hints).toEqual(["Parallel fifths avoided."]);
    });
  });

  describe("transposeHarmonicTimeline", () => {
    it("cập nhật cells và homeKey", () => {
      const tl = engine.transposeHarmonicTimeline(
        {
          homeKey: "C",
          measureCount: 2,
          cells: [
            { measure: 0, chord: "C", impliedKey: "C" },
            { measure: 1, chord: "G7", impliedKey: "C" },
          ],
          events: [
            { measure: 0, type: "key_change", label: "Home", detail: "Key C" },
          ],
        },
        "C",
        "G"
      );
      expect(tl.homeKey).toBe("G");
      expect(tl.cells[0].chord).toBe("G");
      expect(tl.cells[1].chord).toBe("D7");
      expect(tl.events[0].detail).toBe("Key G");
    });
  });

  describe("buildScale & resolveRomanList", () => {
    it("buildScale cho G major", () => {
      const scale = engine.buildScale("G");
      expect(scale.tonic).toBe(7);
      expect(scale.pitchClasses).toEqual([7, 9, 11, 0, 2, 4, 6]);
    });

    it("resolveRomanList", () => {
      expect(engine.resolveRomanList(["I", "V", "vi"], "C")).toEqual([
        "C",
        "G",
        "Am",
      ]);
    });

    it("resolveRomanList fallback khi roman lỗi", () => {
      expect(engine.resolveRomanList(["???"], "C")).toEqual(["???"]);
    });
  });

  describe("isPitchable", () => {
    it("nhận pitch chuẩn", () => {
      expect(engine.isPitchable("F#4")).toBe(true);
      expect(engine.isPitchable("Bb3")).toBe(true);
    });

    it("từ chối percussion token", () => {
      expect(engine.isPitchable("kick")).toBe(false);
    });
  });

  describe("transposeTracks", () => {
    it("transpose pitched, giữ percussion không pitchable", () => {
      const tracks = engine.transposeTracks(
        {
          strings: [createNote({ pitch: "C4", duration: 1, velocity: 80, time: 0, instrument: "v" })],
          woodwinds: [],
          brass: [],
          percussion: [createNote({ pitch: "snare", duration: 1, velocity: 100, time: 0, instrument: "drum" })],
        },
        7,
        "G"
      );
      expect(tracks.strings[0].pitch).toBe("G4");
      expect(tracks.percussion[0].pitch).toBe("snare");
    });
  });

  describe("changeKey — C → G (integration)", () => {
    const result = engine.changeKey("C", "G", sampleModel("C"));
    const { model, meta } = result;

    it("meta đúng interval và key", () => {
      expect(meta.oldKey).toBe("C");
      expect(meta.newKey).toBe("G");
      expect(meta.semitoneShift).toBe(7);
      expect(meta.signature.signatureCount).toBe(1);
    });

    it("cập nhật key và scale", () => {
      expect(model.key).toBe("G");
      expect(model.scale?.tonic).toBe(7);
      expect(model.romans).toEqual(["I", "ii", "iii", "IV", "V", "vi", "vii°"]);
    });

    it("transpose melody pitches", () => {
      expect(model.tracks.strings.map((n) => n.pitch)).toEqual([
        "G4",
        "B4",
        "D5",
      ]);
    });

    it("giữ notation metadata trên note", () => {
      const n = model.tracks.strings[0];
      expect(n.writtenDuration).toBe("q");
      expect(n.staffClef).toBe("treble");
      expect(n.dotted).toBe(true);
      expect(n.dynamic).toBe("mf");
    });

    it("không transpose percussion không pitchable", () => {
      expect(model.tracks.percussion[0].pitch).toBe("kick");
    });

    it("measureChords transposed", () => {
      expect(model.measureChords).toEqual({
        0: "G",
        1: "C",
        2: "D",
        3: "G",
      });
    });

    it("progression romans giữ, chords mới", () => {
      expect(model.progression?.romans).toEqual(["I", "IV", "V", "I"]);
      expect(model.progression?.chords).toEqual(["G", "C", "D", "G"]);
      expect(meta.progressionSymbols).toEqual(["G", "C", "D", "G"]);
    });

    it("cadence romans giữ, symbols resolve", () => {
      expect(model.cadence?.chords).toEqual(["V", "I"]);
      expect(meta.cadenceSymbols).toEqual(["D", "G"]);
    });

    it("harmonization & voiceLeading transposed", () => {
      expect(model.harmonization?.soprano[0].pitch).toBe("G5");
      expect(model.harmonization?.bass[0].pitch).toBe("G3");
      expect(model.harmonization?.chords).toEqual(["I"]);
      expect(model.voiceLeading?.voices.soprano[0].pitch).toBe("A5");
      expect(model.voiceLeading?.hints.length).toBe(1);
    });

    it("harmonic timeline updated", () => {
      expect(model.harmonicTimeline?.homeKey).toBe("G");
      expect(model.harmonicTimeline?.cells[2].chord).toBe("D7");
    });

    it("clipboard transposed", () => {
      expect(model.clipboard?.[0].pitch).toBe("E5");
    });

    it("diatonic chords table trong key mới", () => {
      expect(model.chords?.[0].symbol).toBe("G");
      expect(model.chords?.[4].symbol).toBe("D");
      expect(meta.diatonicTable[0].chordSymbol).toBe("G");
    });
  });

  describe("changeKey — C → Cm (cùng tonic, đổi mode)", () => {
    it("pitch không đổi, scale/harmony re-analyze", () => {
      const model = sampleModel("C");
      const result = engine.changeKey("C", "Cm", model);
      expect(result.meta.semitoneShift).toBe(0);
      expect(result.model.tracks.strings[0].pitch).toBe("C4");
      expect(result.model.key).toBe("Cm");
      expect(result.model.romans?.[0]).toBe("i");
    });
  });

  describe("changeKey — model tối giản", () => {
    it("chỉ tracks + key", () => {
      const result = engine.changeKey("C", "D", {
        key: "C",
        tracks: {
          ...emptyTracks(),
          strings: [
            createNote({
              pitch: "C4",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "v",
            }),
          ],
        },
      });
      expect(result.model.key).toBe("D");
      expect(result.model.tracks.strings[0].pitch).toBe("D4");
      expect(result.meta.cadenceSymbols).toEqual([]);
      expect(result.meta.progressionSymbols).toEqual([]);
    });
  });

  describe("changeKey — F → Bb (flat key spelling)", () => {
    it("enharmonic spelling theo key giáng", () => {
      const result = engine.changeKey("F", "Bb", {
        key: "F",
        tracks: {
          ...emptyTracks(),
          strings: [
            createNote({
              pitch: "F4",
              duration: 1,
              velocity: 80,
              time: 0,
              instrument: "v",
            }),
          ],
        },
        measureChords: { 0: "Bb" },
      });
      expect(result.model.key).toBe("Bb");
      expect(result.model.tracks.strings[0].pitch).toBe("Bb4");
      expect(result.model.measureChords?.[0]).toBe("Eb");
    });
  });

  describe("romanTokenFromSymbol — extensions", () => {
    it("maj7, m7, dim7, m7b5", () => {
      expect(engine.transposeChordSymbol("Cmaj7", "C", "G")).toBe("Gmaj7");
      expect(engine.transposeChordSymbol("Dm7", "C", "G")).toBe("Am7");
      expect(engine.transposeChordSymbol("Bdim7", "C", "G")).toBe("F#dim7");
      expect(engine.transposeChordSymbol("Bm7b5", "C", "G")).toBe("F#m7b5");
    });

    it("dim và aug quality", () => {
      expect(engine.transposeChordSymbol("Bdim", "C", "G")).toBe("F#dim");
      expect(engine.transposeChordSymbol("Caug", "C", "G")).toBe("Gaug");
    });

    it("symbol rỗng giữ nguyên", () => {
      expect(engine.transposeChordSymbol("", "C", "G")).toBe("");
    });
  });

  describe("transposeChordSymbol — fallback by root", () => {
    it("custom suffix giữ suffix", () => {
      const out = engine.transposeChordSymbol("Csus4", "C", "G");
      expect(out).toBe("Gsus4");
    });
  });

  describe("transposeHarmonicTimeline — impliedKey khác home", () => {
    it("normalize impliedKey", () => {
      const tl = engine.transposeHarmonicTimeline(
        {
          homeKey: "C",
          measureCount: 1,
          cells: [{ measure: 0, chord: "C", impliedKey: "G" }],
          events: [],
        },
        "C",
        "F"
      );
      expect(tl.cells[0].impliedKey).toBe("G");
    });

    it("giữ detail cho event không phải key_change", () => {
      const tl = engine.transposeHarmonicTimeline(
        {
          homeKey: "C",
          measureCount: 1,
          cells: [],
          events: [
            { measure: 1, type: "cadence", label: "Auth", detail: "V–I in C" },
          ],
        },
        "C",
        "G"
      );
      expect(tl.events[0].detail).toBe("V–I in C");
    });
  });

  describe("edge cases — coverage", () => {

    it("roman path catch → giữ symbol khi root transpose cũng lỗi", () => {
      expect(engine.transposeChordSymbol("H7", "C", "G")).toBe("H7");
    });

    it("CM7 — major quality + m7 suffix token", () => {
      expect(engine.transposeChordSymbol("CM7", "C", "G")).toBe("Gm7");
    });

    it("suffix token không nhận dạng → giữ roman", () => {
      expect(engine.transposeChordSymbol("C5", "C", "G")).toBe("G5");
    });

    it("suffixLost aug → root fallback", () => {
      expect(engine.transposeChordSymbol("Caug", "C", "G")).toBe("Gaug");
    });

    it("suffixLost m → root fallback", () => {
      expect(engine.transposeChordSymbol("Cmin", "C", "G")).toBe("Gm");
    });

    it("δ maj7 suffix", () => {
      expect(engine.transposeChordSymbol("Cδ", "C", "G")).toBe("Gmaj7");
    });

    it("suffixLost dim khi roman mất dim", () => {
      const out = engine.transposeChordSymbol("Bdim", "C", "G");
      expect(out).toBe("F#dim");
    });

    it("transposeChordByRoot không match root", () => {
      expect(engine.transposeChordSymbol("***", "C", "G")).toBe("***");
    });

    it("harmonic timeline key_change detail thay homeKey", () => {
      const tl = engine.transposeHarmonicTimeline(
        {
          homeKey: "C",
          measureCount: 1,
          cells: [],
          events: [
            { measure: 0, type: "key_change", label: "Mod", detail: "to C major" },
          ],
        },
        "C",
        "G"
      );
      expect(tl.events[0].detail).toBe("to G major");
    });
  });
});
