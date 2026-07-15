/**
 * Phase 3A.5 — Command validation, permissions, and surface policy tests.
 */
import { describe, expect, it } from "vitest";
import { asInstrumentId } from "@/types/orchestralScore";
import {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  EMPTY_EDIT_CHANGE_SET,
  FOUNDATION_TEST_HANDLER_CAPABILITIES,
  TEST_APPLY_TYPE,
  TEST_COMMAND_VERSION,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createEmptyFoundationTestState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  executeEditTransactionWithHistory,
  isFullScoreSurfaceMutationAllowed,
  registerEditCommandHandler,
  registerFoundationTestHandlers,
  registerHistoryTestHandlers,
  type CommandBusHistoryState,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type FoundationTestState,
} from "@/lib/editing/commandBus";

const POLICY_PILOT_TYPE = "POLICY_PILOT_APPLY" as const;

const policyCounters = {
  validateCount: 0,
  executeCount: 0,
  reset() {
    this.validateCount = 0;
    this.executeCount = 0;
  },
};

function makeIdFactory() {
  return createSequentialEditingIdFactory({ prefix: "3a5" });
}

function pilotCapabilities(
  overrides: Partial<EditCommandHandlerCapabilities> = {}
): EditCommandHandlerCapabilities {
  return {
    ...FOUNDATION_TEST_HANDLER_CAPABILITIES,
    allowedSources: ["currentPart", "system", "import"],
    allowedSurfaces: ["currentPart", "headless"],
    requiresActiveInstrument: true,
    headlessSafe: true,
    ...overrides,
  };
}

function createPilotHandler(
  capabilities: EditCommandHandlerCapabilities = pilotCapabilities()
): EditCommandHandler<FoundationTestState> {
  return {
    type: POLICY_PILOT_TYPE,
    version: 1,
    capabilities,
    validate() {
      policyCounters.validateCount += 1;
      return [];
    },
    execute(state, command) {
      policyCounters.executeCount += 1;
      const payload = command.payload as { label?: string };
      return {
        status: "applied",
        state: {
          value: state.value + 1,
          applied: [...state.applied, payload.label ?? "pilot"],
        },
        changeSet: {
          ...EMPTY_EDIT_CHANGE_SET,
          relationIds: ["policy-pilot"],
          structuralChange: false,
        },
        diagnostics: [],
      };
    },
  };
}

function makeRegistry(
  capabilities?: EditCommandHandlerCapabilities
) {
  const registry = createEditCommandRegistry<FoundationTestState>();
  registerEditCommandHandler(registry, createPilotHandler(capabilities));
  return registry;
}

function pilotCommand(
  source: "currentPart" | "system" | "import" | "midi" | "ai" | "fullScore",
  payload: Record<string, unknown> = {}
) {
  return createEditCommandEnvelope({
    id: asEditCommandId("pilot-1"),
    type: POLICY_PILOT_TYPE,
    version: 1,
    source,
    payload,
  });
}

describe("Phase 3A.5 command validation and surface policies", () => {
  it("1. Current Part allowed command", () => {
    policyCounters.reset();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: pilotCommand("currentPart", {
        label: "ok",
        instrumentId: "piano",
      }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.state.value).toBe(1);
    expect(policyCounters.validateCount).toBe(1);
    expect(policyCounters.executeCount).toBe(1);
  });

  it("2. Full Score mutation rejected", () => {
    policyCounters.reset();
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("currentPart", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
      )
    ).toBe(true);
    expect(policyCounters.validateCount).toBe(0);
    expect(policyCounters.executeCount).toBe(0);
  });

  it("3. Full Score state unchanged", () => {
    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: pilotCommand("currentPart", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(),
    });

    expect(result.state).toBe(state);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
  });

  it("4. MIDI source disabled", () => {
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("midi", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(
        pilotCapabilities({
          allowedSources: ["currentPart", "midi", "system"],
        })
      ),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_DISABLED
      )
    ).toBe(true);
  });

  it("5. AI source disabled", () => {
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("ai", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(
        pilotCapabilities({
          allowedSources: ["currentPart", "ai", "system"],
        })
      ),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_DISABLED
      )
    ).toBe(true);
  });

  it("6. Handler source restrictions", () => {
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("import", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(
        pilotCapabilities({
          allowedSources: ["currentPart", "system"],
        })
      ),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_NOT_ALLOWED
      )
    ).toBe(true);
  });

  it("7. Handler surface restrictions", () => {
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("currentPart", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(
        pilotCapabilities({
          allowedSurfaces: ["headless"],
          headlessSafe: true,
        })
      ),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_POLICY_REJECTED
      )
    ).toBe(true);
  });

  it("8. Missing active instrument", () => {
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("currentPart", { label: "no-inst" }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
      }),
      registry: makeRegistry(),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_ACTIVE_INSTRUMENT_REQUIRED
      )
    ).toBe(true);
  });

  it("9. Wrong instrument scope", () => {
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("currentPart", { instrumentId: "violin1" }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
        availableScope: {
          instrumentId: "piano",
          noteIds: ["n1"],
        },
      }),
      registry: makeRegistry(),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_INSTRUMENT_SCOPE_MISMATCH
      )
    ).toBe(true);
  });

  it("10. Headless-safe handler", () => {
    policyCounters.reset();
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("system", { instrumentId: "piano", label: "h" }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(
        pilotCapabilities({
          allowedSurfaces: ["headless"],
          headlessSafe: true,
          allowedSources: ["system"],
        })
      ),
    });

    expect(result.status).toBe("applied");
    expect(policyCounters.executeCount).toBe(1);
  });

  it("11. Non-headless-safe handler rejected", () => {
    policyCounters.reset();
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("system", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(
        pilotCapabilities({
          allowedSurfaces: ["headless"],
          headlessSafe: false,
          allowedSources: ["system"],
        })
      ),
    });

    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_HANDLER_NOT_HEADLESS_SAFE
      )
    ).toBe(true);
    expect(policyCounters.validateCount).toBe(0);
    expect(policyCounters.executeCount).toBe(0);
  });

  it("12. Policy executes before handler", () => {
    policyCounters.reset();
    dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: pilotCommand("currentPart", { instrumentId: "piano" }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry: makeRegistry(),
    });

    expect(policyCounters.validateCount).toBe(0);
    expect(policyCounters.executeCount).toBe(0);
  });

  it("13. Policy rejection creates no history", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const registry = createEditCommandRegistry<CommandBusHistoryState>();
    registerHistoryTestHandlers(registry);
    const state = createEmptyCommandBusHistoryState(asEditRevision(0));

    // Re-register a history apply with requiresActiveInstrument for this check
    // using transaction of HISTORY_TEST_APPLY on fullScore via execute path.
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-policy"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("h1"),
            type: "HISTORY_TEST_APPLY",
            version: 1,
            source: "currentPart",
            payload: { noteId: "n-policy" },
          }),
        ],
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: makeIdFactory(),
      }),
      registry,
      historyAdapter: adapter,
    });

    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
    expect(result.state).toBe(state);
  });

  it("14. Read-only rejection causes no invalidation", () => {
    const state = createEmptyFoundationTestState();
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerFoundationTestHandlers(registry);

    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("apply-ro"),
        type: TEST_APPLY_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system",
        payload: { label: "blocked" },
      }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: makeIdFactory(),
      }),
      registry,
    });

    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(result.changeSet.structuralChange).toBe(false);
    expect(result.changeSet.noteIds).toHaveLength(0);
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
      )
    ).toBe(true);
  });

  it("15. Full Score allowlist opens insert + edit commands", () => {
    expect(isFullScoreSurfaceMutationAllowed("INSERT_FULL_SCORE_NOTE_V1")).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed("INSERT_FULL_SCORE_CHORD_V1")).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed("DELETE_FULL_SCORE_NOTES_V1")).toBe(
      true
    );
    expect(isFullScoreSurfaceMutationAllowed("MOVE_NOTES_TO_STAFF_V1")).toBe(
      false
    );
    expect(isFullScoreSurfaceMutationAllowed("DELETE_NOTES_V1")).toBe(false);
  });
});
