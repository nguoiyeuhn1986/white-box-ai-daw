import { describe, expect, it } from "vitest";
import {
  assertCanonicalIdsUnique,
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  pickFallbackVisibleInstrument,
  resolveProjectPartInstruments,
  setDocumentInstrumentVisible,
} from "@/lib/instrumentRegistry/projectPartInstruments";
import { ORCHESTRA_BY_FAMILY, getOrchestraInstrument } from "@/lib/orchestraInstruments";
import {
  ORCHESTRA_TRACK_CATALOG,
  getOrchestraTrackDef,
} from "@/lib/orchestraTrackCatalog";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { readFileSync } from "fs";
import { join } from "path";
import { useMusicStore } from "@/store/useMusicStore";
import { asNoteId } from "@/types/orchestralScore";
import { emptyTracks } from "@/types/music";

describe("Phase 2F.1 — canonical instrument registry", () => {
  it("keeps compose instrument ids unique", () => {
    expect(assertCanonicalIdsUnique()).toEqual([]);
  });

  it("uses storageFamily strings as adapter but scoreFamily keyboard for piano/celesta/organ", () => {
    const piano = getOrchestraInstrument("piano")!;
    expect(piano.storageFamily).toBe("strings");
    expect(piano.family).toBe("strings");
    expect(piano.scoreFamily).toBe("keyboard");
    expect(getCanonicalInstrument("piano")?.scoreFamily).toBe("keyboard");
    expect(getCanonicalInstrument("celesta")?.scoreFamily).toBe("keyboard");
    expect(getCanonicalInstrument("organ")?.scoreFamily).toBe("keyboard");
    expect(getCanonicalInstrument("harp")?.scoreFamily).toBe("strings");
    expect(ORCHESTRA_BY_FAMILY.strings.map((i) => i.id)).toEqual(
      expect.arrayContaining(["piano", "celesta", "organ", "harp"])
    );
  });

  it("does not keep a duplicate harp_kb catalog id", () => {
    expect(ORCHESTRA_TRACK_CATALOG.some((track) => track.id === "harp_kb")).toBe(
      false
    );
    expect(resolveCanonicalInstrumentId("harp_kb")).toBe("harp");
    expect(getOrchestraTrackDef("harp_kb")?.id).toBe("harp");
    expect(getOrchestraInstrument("harp_kb")?.id).toBe("harp");
  });

  it("hides organ from Current Part until the project instrument is enabled", () => {
    const { orchestralDocument } = getOrchestralFixture("classical-orchestra");
    const document = structuredClone(orchestralDocument);
    const organ = document.instruments.find(
      (instrument) => instrument.templateKey === "organ"
    );
    expect(organ).toBeDefined();
    if (organ) organ.visible = false;

    const hidden = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "violin1",
      orchestralDocument: document,
      partMode: false,
    });
    expect(hidden.map((instrument) => instrument.id)).not.toContain("organ");

    const enabled = setDocumentInstrumentVisible(document, "organ", true);
    const shown = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "violin1",
      orchestralDocument: enabled,
      partMode: false,
    });
    expect(shown.map((instrument) => instrument.id)).toContain("organ");
    expect(
      shown.filter((instrument) => instrument.id === "organ")
    ).toHaveLength(1);
  });

  it("never blanks Current Part when piano is the active visible instrument", () => {
    const { orchestralDocument } = getOrchestralFixture("grand-staff");
    const list = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "piano",
      orchestralDocument,
      partMode: true,
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe("piano");

    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument,
    });
    expect(layout.isPaired).toBe(true);
    expect(layout.staves.map((staff) => staff.clef)).toEqual(["treble", "bass"]);
  });

  it("does not re-inject a deliberately hidden active instrument", () => {
    const { orchestralDocument } = getOrchestralFixture("grand-staff");
    const document = setDocumentInstrumentVisible(
      structuredClone(orchestralDocument),
      "piano",
      false
    );

    const picker = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "piano",
      orchestralDocument: document,
      partMode: false,
    });
    expect(picker.map((instrument) => instrument.id)).not.toContain("piano");

    const part = resolveProjectPartInstruments({
      activeTrack: "strings",
      activeInstrument: "piano",
      orchestralDocument: document,
      partMode: true,
    });
    expect(part.map((instrument) => instrument.id)).not.toContain("piano");
    expect(part.length).toBeGreaterThan(0);
  });

  it("switches away from piano when the active part is hidden", () => {
    const store = useMusicStore;
    const before = store.getState();
    const document = structuredClone(before.orchestralDocument!);
    const noteId = "keep-routing-note";
    document.noteRouting = {
      ...document.noteRouting,
      assignments: {
        ...document.noteRouting.assignments,
        [noteId]: {
          noteId: asNoteId(noteId),
          staffId: document.staves[0]!.id,
          origin: "explicit",
        },
      },
    };

    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      orchestralDocument: document,
    });

    store.getState().setProjectInstrumentVisible("piano", false);
    const after = store.getState();
    expect(after.activeInstrument).not.toBe("piano");
    expect(
      after.orchestralDocument?.instruments.find(
        (instrument) => instrument.templateKey === "piano"
      )?.visible
    ).toBe(false);
    expect(after.orchestralDocument?.noteRouting.assignments[noteId]).toMatchObject({
      origin: "explicit",
      staffId: document.staves[0]!.id,
    });

    const part = resolveProjectPartInstruments({
      activeTrack: after.activeTrack,
      activeInstrument: after.activeInstrument,
      orchestralDocument: after.orchestralDocument,
      partMode: true,
    });
    expect(part).toHaveLength(1);
    expect(part[0]?.id).toBe(after.activeInstrument);

    store.setState(before);
  });

  it("picks a nearby visible fallback by score order", () => {
    const { orchestralDocument } = getOrchestralFixture("classical-orchestra");
    const document = structuredClone(orchestralDocument);
    const piano = document.instruments.find((i) => i.templateKey === "piano")!;
    const fallback = pickFallbackVisibleInstrument(
      setDocumentInstrumentVisible(document, "piano", false),
      {
        preferredStorageFamily: "strings",
        previousScoreOrder: piano.scoreOrder,
      }
    );
    expect(fallback).not.toBe("piano");
    expect(getOrchestraInstrument(fallback)).toBeTruthy();
  });

  it("wires NotationScore through project part instrument resolution", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/NotationScore.tsx"),
      "utf8"
    );
    expect(source).toContain("resolveProjectPartInstruments");
    expect(source).not.toMatch(
      /familyInstruments\.filter\(\(inst\) => inst\.id === activeInstrument\)/
    );
  });

  it("setProjectInstrumentVisible syncs store document visibility", () => {
    const store = useMusicStore;
    const before = store.getState();
    const document = structuredClone(before.orchestralDocument!);
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "violin1",
      orchestralDocument: setDocumentInstrumentVisible(document, "organ", false),
    });

    expect(
      store
        .getState()
        .orchestralDocument?.instruments.find((instrument) => instrument.templateKey === "organ")
        ?.visible
    ).toBe(false);

    store.getState().setProjectInstrumentVisible("organ", true);
    expect(
      store
        .getState()
        .orchestralDocument?.instruments.find((instrument) => instrument.templateKey === "organ")
        ?.visible
    ).toBe(true);

    store.setState(before);
  });
});
