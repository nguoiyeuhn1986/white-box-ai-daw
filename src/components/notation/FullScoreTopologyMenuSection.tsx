"use client";

/**
 * Phase 3H.9 — Compact topology action buttons (menu / Inspector / palette).
 * Dispatches only through useMusicStore → ViaStore → command bus.
 */

import {
  listFullScoreTopologyCommands,
  resolveFullScoreTopologyCommands,
  type FullScoreTopologyCommandAvailability,
  type TopologyUiActionId,
} from "@/lib/fullScoreTopology";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology";
import { asInstrumentId, asStaffId } from "@/types/orchestralScore";
import { useMusicStore } from "@/store/useMusicStore";

export function runFullScoreTopologyUiAction(
  id: TopologyUiActionId,
  availability: FullScoreTopologyCommandAvailability
): void {
  const store = useMusicStore.getState();
  const instrumentId = availability.activeInstrumentId;
  const staffId = availability.activeStaffId;

  switch (id) {
    case "addInstrument":
      store.addFullScoreInstrument({
        registryInstrumentId: asCanonicalInstrumentId("oboe"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      });
      break;
    case "removeInstrument":
      if (!instrumentId) return;
      store.removeFullScoreInstrument({
        instrumentId: asInstrumentId(instrumentId),
        contentPolicy: availability.removeInstrument
          .requiresDestructiveConfirmation
          ? "deleteContents"
          : "requireEmpty",
        routingPolicy: "rejectUnsafe",
        confirmDestructive: Boolean(
          availability.removeInstrument.requiresDestructiveConfirmation
        ),
      });
      break;
    case "reorderInstrument":
    case "reorderFamily":
    case "returnToUnison":
    case "addInstrumentChange":
    case "setDoubling":
    case "createSectionModeSpan":
    case "createCueDirective":
    case "createPartDefinition":
    case "createCondensingGroup":
    case "createPercussionMap":
    case "setPercussionSound":
      // Destination / structure-id / change anchors require dedicated pickers;
      // store APIs remain available for Track Manager and tests.
      break;
    case "addAuxiliaryStaff":
      if (!instrumentId) return;
      store.addFullScoreAuxiliaryStaff({
        instrumentId: asInstrumentId(instrumentId),
        role: "auxiliary",
        ordinal: 1,
        staffType: "pitched",
        clefPolicy: "treble",
        visible: true,
      });
      break;
    case "removeAuxiliaryStaff":
      if (!staffId) return;
      store.removeFullScoreAuxiliaryStaff({
        staffId: asStaffId(staffId),
        contentPolicy: availability.removeAuxiliaryStaff
          .requiresDestructiveConfirmation
          ? "deleteContents"
          : "requireEmpty",
        confirmDestructive: Boolean(
          availability.removeAuxiliaryStaff.requiresDestructiveConfirmation
        ),
      });
      break;
    case "createDivisi":
      if (!instrumentId || !staffId) return;
      {
        const measureId = store.orchestralDocument?.timeline.measures[0]?.id;
        if (!measureId) return;
        store.createFullScoreDivisi({
          instrumentId: asInstrumentId(instrumentId),
          sourceStaffId: asStaffId(staffId),
          start: {
            measureId,
            position: { numerator: 0, denominator: 1 },
          },
          mode: "a2",
          noteDistribution: { kind: "createEmptyDivisionStaves" },
        });
      }
      break;
    case "setClefPolicy":
      if (!staffId) return;
      store.setFullScoreStaffClefPolicy({
        staffId: asStaffId(staffId),
        policy: { source: "explicit", defaultClef: "treble" },
      });
      break;
    case "setStaffType":
      if (!staffId) return;
      store.setFullScoreStaffType({
        staffId: asStaffId(staffId),
        staffType: "pitched",
      });
      break;
    case "setTranspositionPolicy":
      if (!instrumentId) return;
      store.setFullScoreInstrumentTranspositionPolicy({
        instrumentId: asInstrumentId(instrumentId),
        policy: { source: "registry", spellingPolicy: "contextual" },
      });
      break;
    case "toggleVisibility":
      if (!instrumentId) return;
      {
        const doc = store.orchestralDocument;
        const inst = doc?.instruments.find(
          (i) => String(i.id) === instrumentId
        );
        if (!inst) return;
        store.setFullScoreInstrumentVisibility({
          instrumentId: asInstrumentId(instrumentId),
          visible: !inst.visible,
        });
      }
      break;
  }
}

export function FullScoreTopologyMenuSection(props: {
  availability: FullScoreTopologyCommandAvailability;
  onAfterAction?: () => void;
  compact?: boolean;
}): React.ReactNode {
  const { availability, onAfterAction, compact } = props;
  if (!availability.anyEnabled && !availability.activeInstrumentId) {
    return null;
  }

  const stateFor = (
    id: TopologyUiActionId
  ): (typeof availability)[keyof typeof availability] => {
    switch (id) {
      case "addInstrument":
        return availability.addInstrument;
      case "removeInstrument":
        return availability.removeInstrument;
      case "reorderInstrument":
        return availability.reorderInstrument;
      case "reorderFamily":
        return availability.reorderFamily;
      case "addAuxiliaryStaff":
        return availability.addAuxiliaryStaff;
      case "removeAuxiliaryStaff":
        return availability.removeAuxiliaryStaff;
      case "createDivisi":
        return availability.createDivisi;
      case "returnToUnison":
        return availability.returnToUnison;
      case "setDoubling":
        return availability.setDoubling;
      case "addInstrumentChange":
        return availability.addInstrumentChange;
      case "setClefPolicy":
        return availability.setClefPolicy;
      case "setStaffType":
        return availability.setStaffType;
      case "setTranspositionPolicy":
        return availability.setTranspositionPolicy;
      case "toggleVisibility":
        return availability.toggleVisibility;
      case "createSectionModeSpan":
        return availability.createSectionModeSpan;
      case "createCueDirective":
        return availability.createCueDirective;
      case "createPartDefinition":
        return availability.createPartDefinition;
      case "createCondensingGroup":
        return availability.createCondensingGroup;
      case "createPercussionMap":
        return availability.createPercussionMap;
      case "setPercussionSound":
        return availability.setPercussionSound;
    }
  };

  return (
    <>
      <div
        className={
          compact
            ? "mb-1 text-[9px] font-bold uppercase tracking-widest text-[#555]"
            : "px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
        }
        data-full-score-topology-menu="true"
        data-score-topology-command-palette="true"
      >
        Topology
      </div>
      {listFullScoreTopologyCommands().map((command) => {
        const state = stateFor(command.id) as {
          enabled: boolean;
          tooltip: string;
          disabledReason?: string;
        };
        return (
          <button
            key={command.id}
            type="button"
            role="menuitem"
            disabled={!state.enabled}
            title={state.enabled ? state.tooltip : state.disabledReason}
            data-command-name={`topology-${command.id}`}
            data-command-type={command.commandType}
            data-command-policy={state.enabled ? "enabled" : "disabled"}
            className={
              compact
                ? "mb-1 flex w-full items-center justify-between rounded border border-[#333] bg-[#151515] px-2 py-1 text-left text-[10px] text-[#ddd] hover:bg-[#1f1f1f] disabled:cursor-not-allowed disabled:opacity-40"
                : "flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
            }
            onClick={() => {
              if (!state.enabled) return;
              runFullScoreTopologyUiAction(command.id, availability);
              onAfterAction?.();
            }}
          >
            <span>{command.label}</span>
            {command.shortcutHint ? (
              <span className="text-[9px] text-[#666]">{command.shortcutHint}</span>
            ) : null}
          </button>
        );
      })}
    </>
  );
}

/** Re-export for hosts that resolve availability inline. */
export { resolveFullScoreTopologyCommands };
