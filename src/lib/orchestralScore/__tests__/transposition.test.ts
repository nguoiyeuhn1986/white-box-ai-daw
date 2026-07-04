import { describe, expect, it } from "vitest";
import {
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  CONTRABASS_TRANSPOSITION,
  BASS_CLARINET_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  concertPitchFromWritten,
  writtenPitchFromConcert,
} from "@/lib/orchestralScore/transposition/pitchConvert";
import {
  concertKeyFromWrittenKey,
  writtenKeyFromConcertKey,
} from "@/lib/orchestralScore/transposition/keyConvert";

describe("pitch transposition", () => {
  it("Bb clarinet written C4 sounds Bb3", () => {
    expect(concertPitchFromWritten(60, BB_CLARINET_TRANSPOSITION)).toBe(58);
  });

  it("horn in F written C4 sounds F3", () => {
    expect(concertPitchFromWritten(60, HORN_IN_F_TRANSPOSITION)).toBe(53);
  });

  it("piccolo written C4 sounds C5", () => {
    expect(concertPitchFromWritten(60, PICCOLO_TRANSPOSITION)).toBe(72);
  });

  it("contrabass written C3 sounds C2", () => {
    expect(concertPitchFromWritten(48, CONTRABASS_TRANSPOSITION)).toBe(36);
  });

  it("bass clarinet written C4 sounds Bb2", () => {
    expect(concertPitchFromWritten(60, BASS_CLARINET_TRANSPOSITION)).toBe(46);
  });

  it("round-trips written pitch", () => {
    expect(
      writtenPitchFromConcert(
        concertPitchFromWritten(64, BB_CLARINET_TRANSPOSITION),
        BB_CLARINET_TRANSPOSITION
      )
    ).toBe(64);
  });
});

describe("key transposition", () => {
  const concertC = { key: "C", fifths: 0, mode: "major" as const };

  it("concert C major -> Bb clarinet written D major", () => {
    const written = writtenKeyFromConcertKey(concertC, BB_CLARINET_TRANSPOSITION);
    expect(written.fifths).toBe(2);
    expect(concertKeyFromWrittenKey(written, BB_CLARINET_TRANSPOSITION).fifths).toBe(0);
  });

  it("concert C major -> horn in F written G major", () => {
    const written = writtenKeyFromConcertKey(concertC, HORN_IN_F_TRANSPOSITION);
    expect(written.fifths).toBe(1);
  });

  it("piccolo keeps C major", () => {
    const written = writtenKeyFromConcertKey(concertC, PICCOLO_TRANSPOSITION);
    expect(written.fifths).toBe(0);
  });

  it("contrabass keeps C major", () => {
    const written = writtenKeyFromConcertKey(concertC, CONTRABASS_TRANSPOSITION);
    expect(written.fifths).toBe(0);
  });

  it("bass clarinet matches Bb clarinet key behavior", () => {
    const written = writtenKeyFromConcertKey(concertC, BASS_CLARINET_TRANSPOSITION);
    expect(written.fifths).toBe(2);
  });
});
