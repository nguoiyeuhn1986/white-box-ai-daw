"use client";

/**
 * Phase 3J.9 — Compact layout action buttons (menu / Inspector / palette).
 * Dispatches only through useMusicStore → ViaStore → command bus.
 */

import {
  listFullScoreLayoutCommands,
  resolveFullScoreLayoutCommands,
  type FullScoreLayoutCommandAvailability,
  type LayoutUiActionId,
} from "@/lib/fullScoreLayout";
import { asLayoutProfileId, asMeasureId, asPageTemplateId } from "@/types/orchestralScore";
import { useMusicStore } from "@/store/useMusicStore";

export function runFullScoreLayoutUiAction(
  id: LayoutUiActionId,
  availability: FullScoreLayoutCommandAvailability
): void {
  const store = useMusicStore.getState();
  const measureId = availability.activeMeasureId;
  const profileId =
    availability.activeLayoutProfileId ??
    store.orchestralDocument?.layoutProfiles?.[0]?.id;
  const surface =
    availability.surface === "currentPart" ? "currentPart" : "fullScore";

  if (!profileId) return;

  switch (id) {
    case "addSystemBreak":
      if (!measureId) return;
      store.addFullScoreSystemBreak({
        layoutProfileId: asLayoutProfileId(String(profileId)),
        measureId: asMeasureId(measureId),
        edge: "before",
      }, surface);
      break;
    case "addPageBreak":
      if (!measureId) return;
      store.addFullScorePageBreak({
        layoutProfileId: asLayoutProfileId(String(profileId)),
        measureId: asMeasureId(measureId),
        edge: "before",
      }, surface);
      break;
    case "setPageTemplate":
      store.setFullScorePageTemplate({
        pageTemplateId: asPageTemplateId("ui-page-a4"),
        name: "A4 Portrait",
        pageSize: "A4",
        orientation: "portrait",
        margins: {
          topMm: 15,
          rightMm: 15,
          bottomMm: 15,
          leftMm: 15,
        },
        mirrorMargins: false,
      }, surface);
      break;
    case "setHeaderFooter": {
      const templateId =
        store.orchestralDocument?.pageTemplates?.[0]?.id ??
        asPageTemplateId("ui-page-a4");
      store.setFullScoreHeaderFooter({
        pageTemplateId: templateId,
        slots: [
          {
            area: "rightPageFooter",
            text: "{{pageNumber}}",
            alignment: "right",
          },
        ],
      }, surface);
      break;
    }
    case "setStaffVisibility":
    case "setVerticalSpacing":
    case "setMeasureWidth":
    case "setStaffGroup":
    case "setMultimeasureRestPolicy":
      // Profile-aware controls; Inspector / page-setup dialogs supply full payloads.
      break;
  }
}

export function FullScoreLayoutMenuSection(props: {
  availability: FullScoreLayoutCommandAvailability;
  onAfterAction?: () => void;
  compact?: boolean;
}): React.ReactNode {
  const { availability, onAfterAction, compact } = props;
  if (!availability.anyEnabled && !availability.activeLayoutProfileId) {
    return null;
  }

  return (
    <>
      <div
        className={
          compact
            ? "mb-1 text-[9px] font-bold uppercase tracking-widest text-[#555]"
            : "px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
        }
        data-full-score-layout-menu="true"
        data-layout-command-palette="true"
        data-layout-format-menu="true"
      >
        Layout / Format
      </div>
      {listFullScoreLayoutCommands().map((cmd) => {
        const state =
          availability[cmd.id as keyof FullScoreLayoutCommandAvailability];
        if (!state || typeof state !== "object" || !("enabled" in state)) {
          return null;
        }
        return (
          <button
            key={cmd.id}
            type="button"
            disabled={!state.enabled}
            title={state.disabledReason ?? state.tooltip}
            className={
              compact
                ? "block w-full px-2 py-1 text-left text-[11px] disabled:opacity-40"
                : "block w-full px-3 py-1.5 text-left text-xs hover:bg-[#222] disabled:opacity-40"
            }
            data-layout-action={cmd.id}
            onClick={() => {
              runFullScoreLayoutUiAction(cmd.id, availability);
              onAfterAction?.();
            }}
          >
            {cmd.label}
          </button>
        );
      })}
    </>
  );
}

export { resolveFullScoreLayoutCommands };
