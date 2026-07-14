/**
 * Phase 3A.1 — Canonical editing command bus contract tests.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  EDIT_COMMAND_SOURCES,
  EMPTY_EDIT_CHANGE_SET,
  appliedEditResult,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditChangeSet,
  createEditCommandContext,
  createEditCommandEnvelope,
  createSequentialEditingIdFactory,
  noopEditResult,
  rejectedEditResult,
  type EditCommandEnvelope,
  type EditCommandSource,
} from "@/lib/editing/commandBus";

type DemoPayload = {
  noteId: string;
  pitch: string;
};

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

describe("Phase 3A.1 command bus contracts", () => {
  it("1. serializes and deserializes command envelopes via JSON", () => {
    const factory = createSequentialEditingIdFactory({ prefix: "ser" });
    const envelope = createEditCommandEnvelope({
      id: factory.nextCommandId(),
      type: "demo.repitch",
      version: 1,
      source: "currentPart",
      transactionId: factory.nextTransactionId(),
      expectedRevision: asEditRevision(7),
      payload: { noteId: "n1", pitch: "C4" } satisfies DemoPayload,
    });

    const json = JSON.stringify(envelope);
    const parsed = JSON.parse(json) as EditCommandEnvelope<
      "demo.repitch",
      DemoPayload
    >;

    expect(parsed).toEqual(envelope);
    expect(parsed.type).toBe("demo.repitch");
    expect(parsed.version).toBe(1);
    expect(parsed.payload.pitch).toBe("C4");
  });

  it("2. requires explicit command type and version on the envelope", () => {
    const envelope = createEditCommandEnvelope({
      id: asEditCommandId("cmd-explicit"),
      type: "demo.insertNote",
      version: 2,
      source: "midi",
      payload: { noteId: "n2", pitch: "D4" },
    });

    expect(envelope.type).toBe("demo.insertNote");
    expect(envelope.version).toBe(2);
    expect(typeof envelope.version).toBe("number");
  });

  it("3. keeps command IDs stable and opaque (branded, not regenerated)", () => {
    const id = asEditCommandId("stable-cmd-42");
    const again = asEditCommandId("stable-cmd-42");
    const envelope = createEditCommandEnvelope({
      id,
      type: "demo.noop",
      version: 1,
      source: "system",
      payload: {},
    });

    expect(envelope.id).toBe(id);
    expect(envelope.id).toBe(again);
    expect(asEditTransactionId("tx-1")).toBe(asEditTransactionId("tx-1"));
    expect(asEditRevision(3)).toBe(asEditRevision(3));
  });

  it("4. reuses the canonical empty ChangeSet", () => {
    expect(createEditChangeSet()).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(createEditChangeSet({})).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(createEditChangeSet({ structuralChange: false })).toBe(
      EMPTY_EDIT_CHANGE_SET
    );

    const nonempty = createEditChangeSet({
      noteIds: [asNoteId("n1")],
      instrumentIds: [asInstrumentId("piano")],
      staffIds: [asStaffId("staff-1")],
      measureIds: [asMeasureId("m0")],
      relationIds: ["tie-1"],
      engravingMarkIds: ["dyn-1"],
      structuralChange: true,
    });
    expect(nonempty).not.toBe(EMPTY_EDIT_CHANGE_SET);
    expect(nonempty.noteIds).toEqual([asNoteId("n1")]);
    expect(nonempty.structuralChange).toBe(true);
  });

  it("5. applied / noop / rejected result contracts preserve state identity on reject/noop", () => {
    const state = freezeDeep({ notes: ["a"], revision: 1 });
    const changeSet = createEditChangeSet({
      noteIds: [asNoteId("a")],
    });

    const applied = appliedEditResult(state, changeSet);
    expect(applied.status).toBe("applied");
    expect(applied.state).toBe(state);
    expect(applied.changeSet).toBe(changeSet);
    expect(applied.diagnostics).toEqual([]);

    const noop = noopEditResult(state);
    expect(noop.status).toBe("noop");
    expect(noop.state).toBe(state);
    expect(noop.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);

    const rejected = rejectedEditResult(state, [
      {
        code: "READ_ONLY",
        severity: "error",
        commandId: asEditCommandId("cmd-r"),
        message: "Full Score is read-only",
      },
    ]);
    expect(rejected.status).toBe("rejected");
    expect(rejected.state).toBe(state);
    expect(rejected.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(rejected.diagnostics[0]?.code).toBe("READ_ONLY");
  });

  it("6. command contract module source has no DOM / VexFlow / store references", () => {
    const dir = join(process.cwd(), "src/lib/editing/commandBus");
    const files = readdirSync(dir).filter(
      (name) => name.endsWith(".ts") && !name.includes(".test.")
    );
    const stripComments = (source: string) =>
      source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const forbidden =
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore)\b/;

    for (const name of files) {
      // Phase 3A.7 store/history bridge — not a pure contract module.
      if (name.startsWith("currentPartPilotAdapter")) continue;

      const source = stripComments(readFileSync(join(dir, name), "utf8"));
      expect(source, name).not.toMatch(forbidden);
      expect(source, name).not.toMatch(/from ["']react["']/);
      expect(source, name).not.toMatch(/from ["']@\/store\//);
      expect(source, name).not.toMatch(/from ["']@\/components\//);
    }
  });

  it("7. sequential EditingIdFactory is deterministic and avoids Date/random", () => {
    const a = createSequentialEditingIdFactory({ prefix: "qa", start: 1 });
    const b = createSequentialEditingIdFactory({ prefix: "qa", start: 1 });

    expect(a.nextCommandId()).toBe(asEditCommandId("qa-cmd-1"));
    expect(a.nextTransactionId()).toBe(asEditTransactionId("qa-tx-2"));
    expect(a.nextCommandId()).toBe(asEditCommandId("qa-cmd-3"));

    expect(b.nextCommandId()).toBe(asEditCommandId("qa-cmd-1"));
    expect(b.nextTransactionId()).toBe(asEditTransactionId("qa-tx-2"));

    const factorySource = readFileSync(
      join(process.cwd(), "src/lib/editing/commandBus/envelope.ts"),
      "utf8"
    )
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(factorySource).not.toMatch(/Date\.now\(/);
    expect(factorySource).not.toMatch(/Math\.random\(/);
  });

  it("8. keeps execution context separate from the serialized command", () => {
    const factory = createSequentialEditingIdFactory({ prefix: "ctx" });
    const context = createEditCommandContext({
      surface: "currentPart",
      currentRevision: asEditRevision(4),
      readOnly: false,
      idFactory: factory,
      activeInstrumentId: asInstrumentId("violin1"),
    });
    const envelope = createEditCommandEnvelope({
      id: factory.nextCommandId(),
      type: "demo.delete",
      version: 1,
      source: "currentPart",
      payload: { noteId: "n9" },
    });

    const serialized = JSON.parse(JSON.stringify(envelope)) as Record<
      string,
      unknown
    >;
    expect(serialized).not.toHaveProperty("surface");
    expect(serialized).not.toHaveProperty("idFactory");
    expect(serialized).not.toHaveProperty("readOnly");
    expect(serialized).not.toHaveProperty("currentRevision");
    expect(serialized).not.toHaveProperty("activeInstrumentId");

    expect(context.surface).toBe("currentPart");
    expect(context.idFactory).toBe(factory);
    expect(context.activeInstrumentId).toBe(asInstrumentId("violin1"));
  });

  it("9. EditCommandSource values are type-safe and exhaustively listed", () => {
    expect(EDIT_COMMAND_SOURCES).toEqual([
      "currentPart",
      "fullScore",
      "midi",
      "ai",
      "import",
      "system",
    ]);

    for (const source of EDIT_COMMAND_SOURCES) {
      const envelope = createEditCommandEnvelope({
        id: asEditCommandId(`src-${source}`),
        type: "demo.sourceProbe",
        version: 1,
        source,
        payload: {},
      });
      expect(envelope.source).toBe(source);
    }

    const typed: EditCommandSource = "import";
    expect(EDIT_COMMAND_SOURCES.includes(typed)).toBe(true);
  });

  it("10. envelope / result helpers do not mutate frozen inputs", () => {
    const payload = freezeDeep({ noteId: "n-freeze", pitch: "E4" });
    const state = freezeDeep({ value: 1 });
    const diagnostics = freezeDeep([
      {
        code: "PROBE",
        severity: "info" as const,
        commandId: asEditCommandId("cmd-freeze"),
      },
    ]);

    const envelope = createEditCommandEnvelope({
      id: asEditCommandId("cmd-freeze"),
      type: "demo.freeze",
      version: 1,
      source: "system",
      payload,
    });
    expect(envelope.payload).toBe(payload);

    const rejected = rejectedEditResult(state, diagnostics);
    expect(rejected.state).toBe(state);
    expect(rejected.diagnostics).toBe(diagnostics);

    // Mutating helpers must not rewrite frozen payload/state objects.
    expect(() => {
      (payload as { pitch: string }).pitch = "F4";
    }).toThrow();
    expect(() => {
      (state as { value: number }).value = 2;
    }).toThrow();
  });
});
