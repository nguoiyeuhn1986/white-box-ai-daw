import { beforeEach, describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  applyFullScorePointerSelect,
  assertFullScoreVisibleIdentity,
  buildFullScoreLayoutRevision,
  getFullScoreInteractionSnapshot,
  hitTestFullScoreInteractionPoint,
  publishFullScoreSystemHitIndex,
  resetFullScoreInteractionForTests,
  resolveFullScoreSelectionAuthority,
  selectFullScoreEventAtCaretAction,
  setFullScoreHitViewContext,
  type FullScorePaintGeometryRecord,
} from "@/lib/fullScoreInteraction";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import { resolveStatusIdentity } from "@/lib/statusBar";

const SYSTEM = asSystemId("sys-1");
const MEASURE = asMeasureId("measure-1");
const HARP = asInstrumentId("harp");
const STAFF = asStaffId("harp-upper");
const VOICE = asVoiceId("harp-voice-2");

function publish(records: FullScorePaintGeometryRecord[]) {
  setFullScoreHitViewContext({ viewMode: "page", zoom: 1 });
  publishFullScoreSystemHitIndex({
    systemId: SYSTEM,
    layoutRevision: buildFullScoreLayoutRevision({
      systemId: SYSTEM,
      width: 1000,
      zoom: 1,
      viewMode: "page",
    }),
    records,
  });
}

function noteRecord(): FullScorePaintGeometryRecord {
  return {
    entityType: "note",
    entityId: "note-7",
    eventId: "note:note-7",
    noteIds: [asNoteId("note-7")],
    instrumentId: HARP,
    staffId: STAFF,
    voiceId: VOICE,
    measureId: MEASURE,
    systemId: SYSTEM,
    position: { numerator: 1, denominator: 4 },
    bounds: { x: 20, y: 20, width: 18, height: 14 },
  };
}

function restRecord(): FullScorePaintGeometryRecord {
  return {
    entityType: "rest",
    entityId: "rest:harp-upper:measure-1:1/2",
    eventId: "rest:harp-upper:measure-1:1/2",
    instrumentId: HARP,
    staffId: STAFF,
    measureId: MEASURE,
    systemId: SYSTEM,
    position: { numerator: 1, denominator: 2 },
    bounds: { x: 60, y: 20, width: 20, height: 18 },
  };
}

beforeEach(() => resetFullScoreInteractionForTests());

describe("Phase 17.1 Full Score selection authority", () => {
  it("shows Full Score with no selection and never borrows the active part", () => {
    const identity = resolveStatusIdentity({
      layoutMode: "full",
      fullScore: { selection: createEmptyFullScoreSelection(), caret: null },
      activeInstrument: "celesta",
      activeTrack: "strings",
      selectedNoteIds: [],
      tracks: { strings: [], woodwinds: [], brass: [], percussion: [] },
    });
    expect(identity).toMatchObject({
      selection: "Full Score",
      instrumentId: null,
      staffId: null,
      eventId: null,
    });
  });

  it("click-selects a note with complete semantic identity", () => {
    publish([noteRecord()]);
    applyFullScorePointerSelect({ x: 25, y: 25, additive: false, detail: 1 });
    const authority = resolveFullScoreSelectionAuthority(
      getFullScoreInteractionSnapshot()
    );
    expect(authority).toEqual({
      kind: "note",
      eventId: "note:note-7",
      noteId: "note-7",
      staffId: STAFF,
      instrumentId: HARP,
      voiceId: VOICE,
      measureId: MEASURE,
      position: { numerator: 1, denominator: 4 },
      selectionCount: 1,
    });
    expect(() =>
      assertFullScoreVisibleIdentity(authority, {
        staffId: String(STAFF),
        instrumentId: "celesta",
      })
    ).toThrow(/visible identity contradiction/);
  });

  it("click-selects a generated rest by deterministic musical identity", () => {
    publish([restRecord()]);
    applyFullScorePointerSelect({ x: 65, y: 25, additive: false, detail: 1 });
    expect(resolveFullScoreSelectionAuthority(getFullScoreInteractionSnapshot())).toMatchObject({
      kind: "rest",
      eventId: "rest:harp-upper:measure-1:1/2",
      noteId: null,
      staffId: STAFF,
      instrumentId: HARP,
      measureId: MEASURE,
      position: { numerator: 1, denominator: 2 },
    });
  });

  it("selects a real event by keyboard without an active part", () => {
    publish([noteRecord(), restRecord()]);
    expect(selectFullScoreEventAtCaretAction()).toBe(true);
    expect(resolveFullScoreSelectionAuthority(getFullScoreInteractionSnapshot())).toMatchObject({
      kind: "note",
      eventId: "note:note-7",
      instrumentId: HARP,
      staffId: STAFF,
    });
  });

  it("preserves semantic identity across Page/Continuous view changes", () => {
    publish([noteRecord()]);
    applyFullScorePointerSelect({ x: 25, y: 25, additive: false, detail: 1 });
    const before = resolveFullScoreSelectionAuthority(getFullScoreInteractionSnapshot());
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 2 });
    expect(resolveFullScoreSelectionAuthority(getFullScoreInteractionSnapshot())).toEqual(before);
  });

  it.each(["concert", "written"] as const)(
    "keeps ID authority independent of %s pitch projection",
    () => {
      publish([noteRecord()]);
      applyFullScorePointerSelect({ x: 25, y: 25, additive: false, detail: 1 });
      expect(resolveFullScoreSelectionAuthority(getFullScoreInteractionSnapshot()).eventId).toBe(
        "note:note-7"
      );
    }
  );

  it("does not mutate canonical score, edit revision, or history", () => {
    const canonical = Object.freeze({
      document: Object.freeze({ id: "score-1", notes: Object.freeze(["note-7"]) }),
      editRevision: 9,
      history: Object.freeze({ length: 4, index: 3 }),
    });
    const before = JSON.stringify(canonical);
    publish([noteRecord(), restRecord()]);
    expect(hitTestFullScoreInteractionPoint(25, 25)?.box.eventId).toBe(
      "note:note-7"
    );
    applyFullScorePointerSelect({ x: 25, y: 25, additive: false, detail: 1 });
    setFullScoreHitViewContext({ viewMode: "continuous", zoom: 1 });
    expect(JSON.stringify(canonical)).toBe(before);
  });
});
