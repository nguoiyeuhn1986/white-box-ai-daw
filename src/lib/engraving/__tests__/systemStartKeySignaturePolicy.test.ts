import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE,
  classifySystemStartKeyDiagnostic,
  resolveDisplayedKeySignature,
  shouldSuppressSystemStartKeySignature,
} from "@/lib/engraving/systemStartKeySignaturePolicy";
import {
  isSystemInitialColumn,
  resolveSystemStartAttributes,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";

function systemStartOptions(
  partial: Parameters<typeof resolveSystemStartAttributes>[1]
): Parameters<typeof resolveSystemStartAttributes>[1] {
  return partial;
}

describe("system-start key signature house style", () => {
  it("house style: Clarinet/Horn use written keys; pitched mallets show keys; timpani/unpitched omit", () => {
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.transposingInstrumentsKeyPolicy).toBe(
      "written"
    );
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.timpaniShowKeySignature).toBe(false);
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.unpitchedPercussionShowKeySignature).toBe(
      false
    );
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.pitchedMalletsShowKeySignature).toBe(true);
  });

  it("Timpani: clef + time, no key; not missing", () => {
    const resolved = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: false,
        lineStart: true,
        defaultClef: "percussion",
        staffClef: "percussion",
        staffRole: "percussion",
        staffFamily: "percussion",
        instrumentId: "timpani",
        fallbackKeySignature: "G",
        fallbackTimeSignature: "4/4",
      })
    );
    expect(resolved.clef).toBe("percussion");
    expect(resolved.timeSignature).toBe("4/4");
    expect(resolved.keySignature).toBeUndefined();
    expect(resolved.keySignatureApplied).toBe(false);
    expect(resolved.suppressed).toEqual(["keySignature"]);
    expect(resolved.missing).not.toContain("keySignature");
    expect(resolved.keyDiagnostic).toBe("suppressed");
    expect(resolved.missing).toEqual([]);
  });

  it("Snare / Cymbals: no key; intentional suppress", () => {
    for (const instrumentId of ["snare", "cymbal", "bass_drum"]) {
      const resolved = resolveSystemStartAttributes(
        { keySignature: "G", timeSignature: "4/4" },
        systemStartOptions({
          systemStart: true,
          lineStart: false,
          defaultClef: "percussion",
          staffClef: "percussion",
          staffRole: "percussion",
          staffFamily: "percussion",
          instrumentId,
        })
      );
      expect(resolved.keySignatureApplied).toBe(false);
      expect(resolved.suppressed).toContain("keySignature");
      expect(resolved.missing).not.toContain("keySignature");
      expect(resolved.keyDiagnostic).toBe("suppressed");
      expect(shouldSuppressSystemStartKeySignature({
        clef: "percussion",
        role: "percussion",
        family: "percussion",
        instrumentId,
      })).toBe(true);
    }
  });

  it("Violin / Flute / Piano: show key", () => {
    const cases = [
      {
        instrumentId: "violin1",
        staffClef: "treble" as const,
        staffFamily: "strings",
        staffRole: "main" as const,
      },
      {
        instrumentId: "flute",
        staffClef: "treble" as const,
        staffFamily: "woodwinds",
        staffRole: "main" as const,
      },
      {
        instrumentId: "piano",
        staffClef: "treble" as const,
        staffFamily: "keyboards",
        staffRole: "upper" as const,
      },
    ];
    for (const entry of cases) {
      const resolved = resolveSystemStartAttributes(
        { keySignature: "G", timeSignature: "4/4" },
        systemStartOptions({
          systemStart: true,
          lineStart: false,
          defaultClef: entry.staffClef,
          staffClef: entry.staffClef,
          staffFamily: entry.staffFamily,
          staffRole: entry.staffRole,
          instrumentId: entry.instrumentId,
        })
      );
      expect(resolved.keySignature).toBe("G");
      expect(resolved.keySignatureApplied).toBe(true);
      expect(resolved.suppressed).toEqual([]);
      expect(resolved.missing).toEqual([]);
      expect(resolved.keyDiagnostic).toBe("applied");
    }
  });

  it("Clarinet / Horn: house style prefers written key", () => {
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.transposingInstrumentsKeyPolicy).toBe(
      "written"
    );

    const clarinet = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "woodwinds",
        staffRole: "main",
        instrumentId: "clarinet",
        fallbackKeySignature: "G",
        writtenKeySignature: "A",
      })
    );
    expect(clarinet.keySignatureApplied).toBe(true);
    expect(clarinet.keySignature).toBe("A");
    expect(clarinet.keyDiagnostic).toBe("applied");

    const horn = resolveDisplayedKeySignature({
      concertKey: "C",
      writtenKey: "G",
      instrumentId: "horn",
      family: "brass",
    });
    expect(horn).toBe("G");

    const violinKeepsConcert = resolveDisplayedKeySignature({
      concertKey: "G",
      writtenKey: "A",
      instrumentId: "violin1",
      family: "strings",
    });
    expect(violinKeepsConcert).toBe("G");
  });

  it("pitched mallet follows house style: show key on pitched clef", () => {
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.pitchedMalletsShowKeySignature).toBe(true);

    const marimba = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: false,
        lineStart: true,
        defaultClef: "treble",
        staffClef: "treble",
        // Still in percussion family, but pitched-mallet override applies.
        staffFamily: "percussion",
        staffRole: "main",
        instrumentId: "marimba",
      })
    );
    expect(shouldSuppressSystemStartKeySignature({
      clef: "treble",
      family: "percussion",
      role: "main",
      instrumentId: "marimba",
    })).toBe(false);
    expect(marimba.keySignatureApplied).toBe(true);
    expect(marimba.keySignature).toBe("G");
    expect(marimba.suppressed).toEqual([]);
    expect(marimba.missing).toEqual([]);
    expect(marimba.keyDiagnostic).toBe("applied");

    const tubular = resolveSystemStartAttributes(
      { keySignature: "D", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "percussion",
        instrumentId: "tubular_bells",
      })
    );
    expect(tubular.keySignatureApplied).toBe(true);
    expect(tubular.keySignature).toBe("D");
  });

  it("intentional suppression never classifies as SYSTEM_START_SIGNATURE_MISSING", () => {
    const timpani = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "percussion",
        staffClef: "percussion",
        staffRole: "percussion",
        staffFamily: "percussion",
        instrumentId: "timpani",
      })
    );
    expect(timpani.keyDiagnostic).toBe("suppressed");
    expect(timpani.missing).not.toContain("keySignature");
    expect(
      classifySystemStartKeyDiagnostic({
        restate: true,
        suppressed: true,
        keySignatureApplied: false,
        hasKeyValue: false,
      })
    ).toBe("suppressed");
  });

  it("pitched staff that should have a key still reports missing when absent", () => {
    const violinMissingKey = resolveSystemStartAttributes(
      { timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "strings",
        staffRole: "main",
        instrumentId: "violin1",
        // no fallbackKeySignature → truly missing
      })
    );
    expect(shouldSuppressSystemStartKeySignature({
      clef: "treble",
      family: "strings",
      role: "main",
      instrumentId: "violin1",
    })).toBe(false);
    expect(violinMissingKey.missing).toContain("keySignature");
    expect(violinMissingKey.suppressed).toEqual([]);
    expect(violinMissingKey.keyDiagnostic).toBe("missing");
    expect(violinMissingKey.keySignatureApplied).toBe(false);
  });

  it("Page and Continuous resolve identical attributes for the same inputs", () => {
    const shared = {
      systemStart: false as const,
      lineStart: true as const,
      defaultClef: "treble" as const,
      staffClef: "treble" as const,
      staffFamily: "woodwinds",
      staffRole: "main" as const,
      instrumentId: "flute",
      fallbackKeySignature: "G",
      fallbackTimeSignature: "4/4",
    };
    const page = resolveSystemStartAttributes({ keySignature: "G", timeSignature: "4/4" }, shared);
    const continuous = resolveSystemStartAttributes(
      { keySignature: "G", timeSignature: "4/4" },
      shared
    );
    expect(page).toEqual(continuous);
    expect(isSystemInitialColumn({ systemStart: true, lineStart: false })).toBe(
      isSystemInitialColumn({ systemStart: false, lineStart: true })
    );

    const pageSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowPageRenderer.ts"),
      "utf8"
    );
    const continuousSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowContinuousRenderer.ts"),
      "utf8"
    );
    const systemSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowSystemRenderer.ts"),
      "utf8"
    );
    expect(pageSource).toContain("renderOrchestralSystem");
    expect(continuousSource).toContain("renderOrchestralSystem");
    expect(systemSource).toContain("createOrchestralStave");
    expect(systemSource).toContain("SYSTEM_START_KEY_SIGNATURE_SUPPRESSED");
    expect(systemSource).toContain("SYSTEM_START_SIGNATURE_MISSING");
  });
});
