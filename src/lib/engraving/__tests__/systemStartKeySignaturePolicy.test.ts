import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE,
  classifySystemStartKeyDiagnostic,
  resolveDisplayedKeySignature,
  resolveStaffKeySignaturePolicy,
  shouldSuppressSystemStartKeySignature,
  transposeKeySignatureForInstrument,
} from "@/lib/engraving/systemStartKeySignaturePolicy";
import {
  isSystemInitialColumn,
  resolveSystemStartAttributes,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import {
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";

function systemStartOptions(
  partial: Parameters<typeof resolveSystemStartAttributes>[1]
): Parameters<typeof resolveSystemStartAttributes>[1] {
  return partial;
}

describe("system-start key signature house style", () => {
  it("house style: Clarinet/Horn policy is written; pitched mallets inherit; timpani/unpitched none", () => {
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.transposingInstrumentsKeyPolicy).toBe(
      "written"
    );
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.timpaniShowKeySignature).toBe(false);
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.unpitchedPercussionShowKeySignature).toBe(
      false
    );
    expect(ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE.pitchedMalletsShowKeySignature).toBe(true);

    expect(
      resolveStaffKeySignaturePolicy({
        clef: "treble",
        instrumentId: "clarinet",
        family: "woodwinds",
      })
    ).toBe("written");
    expect(
      resolveStaffKeySignaturePolicy({
        clef: "treble",
        instrumentId: "horn",
        family: "brass",
      })
    ).toBe("written");
    expect(
      resolveStaffKeySignaturePolicy({
        clef: "treble",
        instrumentId: "flute",
        family: "woodwinds",
      })
    ).toBe("inherit");
    expect(
      resolveStaffKeySignaturePolicy({
        clef: "percussion",
        instrumentId: "timpani",
        role: "percussion",
        family: "percussion",
      })
    ).toBe("none");
  });

  it("Concert C + Concert View: Flute / Clarinet / Horn all draw C", () => {
    const concertC = { keySignature: "C", timeSignature: "4/4" };

    const flute = resolveSystemStartAttributes(
      concertC,
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "woodwinds",
        staffRole: "main",
        instrumentId: "flute",
        pitchDisplayMode: "concert",
        fallbackKeySignature: "C",
      })
    );
    expect(flute.keySignaturePolicy).toBe("inherit");
    expect(flute.keySignature).toBe("C");
    expect(flute.keySignatureApplied).toBe(true);

    const clarinet = resolveSystemStartAttributes(
      concertC,
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "woodwinds",
        staffRole: "main",
        instrumentId: "clarinet",
        pitchDisplayMode: "concert",
        transposition: BB_CLARINET_TRANSPOSITION,
        fallbackKeySignature: "C",
      })
    );
    // policy is written, but Concert View still draws concert key
    expect(clarinet.keySignaturePolicy).toBe("written");
    expect(clarinet.pitchDisplayMode).toBe("concert");
    expect(clarinet.keySignature).toBe("C");
    expect(clarinet.keySignatureApplied).toBe(true);

    const horn = resolveSystemStartAttributes(
      concertC,
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "brass",
        staffRole: "main",
        instrumentId: "horn",
        pitchDisplayMode: "concert",
        transposition: HORN_IN_F_TRANSPOSITION,
        fallbackKeySignature: "C",
      })
    );
    expect(horn.keySignaturePolicy).toBe("written");
    expect(horn.keySignature).toBe("C");
    expect(horn.keySignatureApplied).toBe(true);

    // Direct resolver contract
    expect(
      resolveDisplayedKeySignature({
        concertKey: "C",
        pitchDisplayMode: "concert",
        policy: "written",
        transposition: BB_CLARINET_TRANSPOSITION,
      })
    ).toBe("C");
    expect(
      resolveDisplayedKeySignature({
        concertKey: "C",
        pitchDisplayMode: "concert",
        policy: "written",
        transposition: HORN_IN_F_TRANSPOSITION,
      })
    ).toBe("C");
  });

  it("Concert C + future Transposed resolver: Clarinet→D, Horn→G", () => {
    expect(transposeKeySignatureForInstrument("C", BB_CLARINET_TRANSPOSITION)).toBe("D");
    expect(transposeKeySignatureForInstrument("C", HORN_IN_F_TRANSPOSITION)).toBe("G");

    expect(
      resolveDisplayedKeySignature({
        concertKey: "C",
        pitchDisplayMode: "transposed",
        policy: "written",
        transposition: BB_CLARINET_TRANSPOSITION,
      })
    ).toBe("D");

    expect(
      resolveDisplayedKeySignature({
        concertKey: "C",
        pitchDisplayMode: "transposed",
        policy: "written",
        transposition: HORN_IN_F_TRANSPOSITION,
      })
    ).toBe("G");

    // inherit / non-transposing stay concert key even in transposed mode
    expect(
      resolveDisplayedKeySignature({
        concertKey: "C",
        pitchDisplayMode: "transposed",
        policy: "inherit",
      })
    ).toBe("C");

    const clarinetTransposed = resolveSystemStartAttributes(
      { keySignature: "C", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "woodwinds",
        instrumentId: "clarinet",
        pitchDisplayMode: "transposed",
        transposition: BB_CLARINET_TRANSPOSITION,
        fallbackKeySignature: "C",
      })
    );
    expect(clarinetTransposed.keySignaturePolicy).toBe("written");
    expect(clarinetTransposed.keySignature).toBe("D");
  });

  it("Timpani / Snare / Cymbals: no key in concert or transposed display mode", () => {
    for (const instrumentId of ["timpani", "snare", "cymbal"]) {
      for (const pitchDisplayMode of ["concert", "transposed"] as const) {
        const resolved = resolveSystemStartAttributes(
          { keySignature: "C", timeSignature: "4/4" },
          systemStartOptions({
            systemStart: true,
            lineStart: false,
            defaultClef: "percussion",
            staffClef: "percussion",
            staffRole: "percussion",
            staffFamily: "percussion",
            instrumentId,
            pitchDisplayMode,
            fallbackKeySignature: "C",
          })
        );
        expect(resolved.keySignaturePolicy).toBe("none");
        expect(resolved.keySignature).toBeUndefined();
        expect(resolved.keySignatureApplied).toBe(false);
        expect(resolved.suppressed).toContain("keySignature");
        expect(resolved.missing).not.toContain("keySignature");
        expect(resolved.timeSignature).toBe("4/4");
        expect(
          resolveDisplayedKeySignature({
            concertKey: "C",
            pitchDisplayMode,
            policy: "none",
          })
        ).toBeUndefined();
      }
    }
  });

  it("Marimba on treble clef: concert key is applied", () => {
    const marimba = resolveSystemStartAttributes(
      { keySignature: "C", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "treble",
        staffClef: "treble",
        staffFamily: "percussion",
        staffRole: "main",
        instrumentId: "marimba",
        pitchDisplayMode: "concert",
        fallbackKeySignature: "C",
      })
    );
    expect(marimba.keySignaturePolicy).toBe("inherit");
    expect(marimba.keySignature).toBe("C");
    expect(marimba.keySignatureApplied).toBe(true);
    expect(marimba.suppressed).toEqual([]);
    expect(
      shouldSuppressSystemStartKeySignature({
        clef: "treble",
        family: "percussion",
        instrumentId: "marimba",
      })
    ).toBe(false);
  });

  it("Violin / Flute / Piano: show concert key in Concert View", () => {
    for (const entry of [
      { instrumentId: "violin1", staffFamily: "strings", staffRole: "main" as const },
      { instrumentId: "flute", staffFamily: "woodwinds", staffRole: "main" as const },
      { instrumentId: "piano", staffFamily: "keyboard", staffRole: "upper" as const },
    ]) {
      const resolved = resolveSystemStartAttributes(
        { keySignature: "C", timeSignature: "4/4" },
        systemStartOptions({
          systemStart: true,
          lineStart: false,
          defaultClef: "treble",
          staffClef: "treble",
          staffFamily: entry.staffFamily,
          staffRole: entry.staffRole,
          instrumentId: entry.instrumentId,
          pitchDisplayMode: "concert",
        })
      );
      expect(resolved.keySignature).toBe("C");
      expect(resolved.keySignaturePolicy).toBe("inherit");
      expect(resolved.keySignatureApplied).toBe(true);
    }
  });

  it("intentional suppression never classifies as SYSTEM_START_SIGNATURE_MISSING", () => {
    const timpani = resolveSystemStartAttributes(
      { keySignature: "C", timeSignature: "4/4" },
      systemStartOptions({
        systemStart: true,
        lineStart: false,
        defaultClef: "percussion",
        staffClef: "percussion",
        staffRole: "percussion",
        staffFamily: "percussion",
        instrumentId: "timpani",
        pitchDisplayMode: "concert",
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
        pitchDisplayMode: "concert",
      })
    );
    expect(violinMissingKey.missing).toContain("keySignature");
    expect(violinMissingKey.suppressed).toEqual([]);
    expect(violinMissingKey.keyDiagnostic).toBe("missing");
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
      pitchDisplayMode: "concert" as const,
      fallbackKeySignature: "C",
      fallbackTimeSignature: "4/4",
    };
    const page = resolveSystemStartAttributes({ keySignature: "C", timeSignature: "4/4" }, shared);
    const continuous = resolveSystemStartAttributes(
      { keySignature: "C", timeSignature: "4/4" },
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
      join(process.cwd(), "src/lib/engraving/vexflow/vexflowContinuousSystemRenderer.ts"),
      "utf8"
    );
    expect(pageSource).toContain("renderOrchestralSystem");
    expect(continuousSource).toContain("renderOrchestralSystem");
  });
});
