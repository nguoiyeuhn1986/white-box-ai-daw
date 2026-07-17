"use client";

/**
 * Phase 3G.9 — Compact Full Score mark command menu (context / palette attrs).
 * Dispatches through store actions that already route to ViaStore + command bus.
 */

import { listArticulationAddCommands } from "@/lib/notation/expressive/articulationCommandPolicy";
import { listDynamicInsertCommands } from "@/lib/notation/expressive/dynamicCommandPolicy";
import { listHairpinInsertCommands } from "@/lib/notation/expressive/hairpinCommandPolicy";
import { listArpeggioInsertCommands } from "@/lib/notation/performance/arpeggioCommandPolicy";
import { listGlissandoInsertCommands } from "@/lib/notation/performance/glissandoCommandPolicy";
import { listPedalInsertCommands } from "@/lib/notation/performance/pedalCommandPolicy";
import { listOttavaInsertCommands } from "@/lib/notation/performance/ottavaCommandPolicy";
import { listTremoloStrokeCommands } from "@/lib/notation/performance/tremoloCommandPolicy";
import {
  listFullScoreTieCommands,
  listFullScoreSlurCommands,
  resolveFullScoreTieCommands,
  resolveFullScoreSlurCommands,
  type FullScoreTieCommandAvailability,
  type FullScoreSlurCommandAvailability,
} from "@/lib/fullScoreRelation";
import {
  resolveFullScoreArticulationCommands,
  resolveFullScoreDynamicCommands,
  type FullScoreArticulationCommandAvailability,
  type FullScoreDynamicCommandAvailability,
} from "@/lib/fullScoreArticulationDynamic";
import {
  resolveFullScoreHairpinCommands,
  type FullScoreHairpinCommandAvailability,
} from "@/lib/fullScoreHairpinExpressionText";
import {
  resolveFullScorePedalCommands,
  resolveFullScoreOttavaCommands,
  resolveFullScoreTremoloCommands,
  type FullScorePedalCommandAvailability,
  type FullScoreOttavaCommandAvailability,
  type FullScoreTremoloCommandAvailability,
} from "@/lib/fullScorePedalOttavaTremolo";
import {
  resolveFullScoreArpeggioCommands,
  resolveFullScoreGlissandoCommands,
  type FullScoreArpeggioCommandAvailability,
  type FullScoreGlissandoCommandAvailability,
} from "@/lib/fullScoreArpeggioGlissando";
import { getFullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction";
import { useMusicStore } from "@/store/useMusicStore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";

export type FullScoreMarkMenuAvailability = {
  ties: FullScoreTieCommandAvailability;
  slurs: FullScoreSlurCommandAvailability;
  articulations: FullScoreArticulationCommandAvailability;
  dynamics: FullScoreDynamicCommandAvailability;
  hairpins: FullScoreHairpinCommandAvailability;
  pedals: FullScorePedalCommandAvailability;
  ottavas: FullScoreOttavaCommandAvailability;
  tremolos: FullScoreTremoloCommandAvailability;
  arpeggios: FullScoreArpeggioCommandAvailability;
  glissandos: FullScoreGlissandoCommandAvailability;
  anyEnabled: boolean;
};

export function resolveFullScoreMarkMenuAvailability(input: {
  tracks: Tracks;
  orchestralDocument: OrchestralScoreDocument | null | undefined;
  scoreEditorFocused?: boolean;
}): FullScoreMarkMenuAvailability {
  const interaction = getFullScoreInteractionSnapshot();
  const focused = input.scoreEditorFocused ?? true;
  const base = {
    layoutMode: "full" as const,
    interaction,
    orchestralDocument: input.orchestralDocument,
    scoreEditorFocused: focused,
  };
  const ties = resolveFullScoreTieCommands(base);
  const slurs = resolveFullScoreSlurCommands(base);
  const articulations = resolveFullScoreArticulationCommands(base);
  const dynamics = resolveFullScoreDynamicCommands(base);
  const hairpins = resolveFullScoreHairpinCommands({
    ...base,
    tracks: input.tracks,
  });
  const pedals = resolveFullScorePedalCommands({
    ...base,
    tracks: input.tracks,
  });
  const ottavas = resolveFullScoreOttavaCommands({
    ...base,
    tracks: input.tracks,
  });
  const tremolos = resolveFullScoreTremoloCommands(base);
  const arpeggios = resolveFullScoreArpeggioCommands({
    ...base,
    tracks: input.tracks,
  });
  const glissandos = resolveFullScoreGlissandoCommands({
    ...base,
    tracks: input.tracks,
  });
  return {
    ties,
    slurs,
    articulations,
    dynamics,
    hairpins,
    pedals,
    ottavas,
    tremolos,
    arpeggios,
    glissandos,
    anyEnabled:
      ties.anyEnabled ||
      slurs.anyEnabled ||
      articulations.anyEnabled ||
      dynamics.anyEnabled ||
      hairpins.anyEnabled ||
      pedals.anyEnabled ||
      ottavas.anyEnabled ||
      tremolos.anyEnabled ||
      arpeggios.anyEnabled ||
      glissandos.anyEnabled,
  };
}

function MenuButton(props: {
  label: string;
  commandName: string;
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
  onClick: () => void;
}): React.ReactNode {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={!props.enabled}
      title={props.enabled ? props.tooltip : props.disabledReason}
      data-command-name={props.commandName}
      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
      onClick={props.onClick}
    >
      <span>{props.label}</span>
    </button>
  );
}

export function FullScoreMarkMenuSection(props: {
  availability: FullScoreMarkMenuAvailability;
  onAfterAction?: () => void;
}): React.ReactNode {
  const { availability, onAfterAction } = props;
  const store = useMusicStore.getState();
  const after = () => onAfterAction?.();

  if (!availability.anyEnabled) return null;

  return (
    <>
      <div
        className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
        data-full-score-mark-menu="true"
        data-score-tie-menu="true"
        data-score-slur-menu="true"
        data-score-articulation-menu="true"
        data-score-dynamic-menu="true"
        data-score-hairpin-menu="true"
        data-score-expression-text-menu="true"
      >
        Notation marks
      </div>
      {listFullScoreTieCommands().map((command) => {
        const state =
          command.kind === "create"
            ? availability.ties.create
            : availability.ties.remove;
        return (
          <MenuButton
            key={`tie-${command.kind}`}
            label={command.label}
            commandName={`full-score-tie-${command.kind}`}
            enabled={state.enabled}
            tooltip={state.tooltip}
            disabledReason={state.disabledReason}
            onClick={() => {
              store.applyTieCommand(command.kind);
              after();
            }}
          />
        );
      })}
      {listFullScoreSlurCommands().map((command) => {
        const state =
          command.kind === "create"
            ? availability.slurs.create
            : availability.slurs.remove;
        return (
          <MenuButton
            key={`slur-${command.kind}`}
            label={command.label}
            commandName={`full-score-slur-${command.kind}`}
            enabled={state.enabled}
            tooltip={state.tooltip}
            disabledReason={state.disabledReason}
            onClick={() => {
              store.applySlurCommand(command.kind);
              after();
            }}
          />
        );
      })}
      {listArticulationAddCommands().map((command) => {
        const state = availability.articulations.add[command.kind];
        return (
          <MenuButton
            key={`art-${command.kind}`}
            label={`Add ${command.label}`}
            commandName={`full-score-articulation-add-${command.kind}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.addArticulation(command.kind);
              after();
            }}
          />
        );
      })}
      {listDynamicInsertCommands().map((command) => {
        const state = availability.dynamics.add[command.kind];
        return (
          <MenuButton
            key={`dyn-${command.kind}`}
            label={`Dynamic ${command.label}`}
            commandName={`full-score-dynamic-add-${command.kind}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.addDynamicMark(command.kind);
              after();
            }}
          />
        );
      })}
      {listHairpinInsertCommands().map((command) => {
        const state = availability.hairpins.add[command.kind];
        return (
          <MenuButton
            key={`hp-${command.kind}`}
            label={command.label}
            commandName={`full-score-hairpin-add-${command.kind}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.createHairpin(command.kind);
              after();
            }}
          />
        );
      })}
      {listPedalInsertCommands().map((command) => {
        const state = availability.pedals.add[command.kind];
        return (
          <MenuButton
            key={`pedal-${command.kind}`}
            label={command.label}
            commandName={`full-score-pedal-add-${command.kind}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.createPedal(command.kind);
              after();
            }}
          />
        );
      })}
      {listOttavaInsertCommands().map((command) => {
        const state = availability.ottavas.add[command.kind];
        return (
          <MenuButton
            key={`ottava-${command.kind}`}
            label={command.label}
            commandName={`full-score-ottava-add-${command.kind}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.createOttava(command.kind);
              after();
            }}
          />
        );
      })}
      {listTremoloStrokeCommands().map((command) => {
        const state = availability.tremolos.addSingle[command.strokes];
        return (
          <MenuButton
            key={`trem-${command.strokes}`}
            label={`Tremolo ${command.strokes}`}
            commandName={`full-score-tremolo-add-${command.strokes}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.addSingleTremolo(command.strokes);
              after();
            }}
          />
        );
      })}
      {listArpeggioInsertCommands().map((command) => {
        const state = availability.arpeggios.add[command.style];
        return (
          <MenuButton
            key={`arp-${command.style}`}
            label={command.label}
            commandName={`full-score-arpeggio-add-${command.style}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.addArpeggio(command.style);
              after();
            }}
          />
        );
      })}
      {listGlissandoInsertCommands().map((command) => {
        const state = availability.glissandos.add[command.kind];
        return (
          <MenuButton
            key={`gliss-${command.kind}`}
            label={command.label}
            commandName={`full-score-glissando-add-${command.kind}`}
            enabled={Boolean(state?.enabled)}
            tooltip={state?.tooltip ?? ""}
            disabledReason={state?.disabledReason}
            onClick={() => {
              store.createGlissando(command.kind);
              after();
            }}
          />
        );
      })}
      <div className="my-1 border-t border-[#2a2a2a]" />
    </>
  );
}
