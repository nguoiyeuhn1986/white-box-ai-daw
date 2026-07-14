"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  applyUnifiedSuggestion,
  compositionFingerprint,
  generateUnifiedAiSuggestions,
} from "@/lib/unifiedAiSuggestions";
import { formatMeasureRange } from "@/lib/aiSuggestionMetadata";
import {
  buildHarmonyPreviewOverlay,
  canApplyHarmonySuggestion,
  confidenceLabel,
} from "@/lib/harmonySuggestionActions";
import {
  clearHarmonyPreviewOverlay,
  setHarmonyPreviewOverlay,
} from "@/lib/harmonyLanePreviewStore";
import { runInspectorExplain } from "@/lib/inspectorAiActions";
import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";
import {
  SCORE_POINTER_LAYER,
  aiChromeContainerPointerClassName,
  aiChromeInteractivePointerClassName,
} from "@/lib/engraving/scorePointerOverlayPolicy";
import { useAiSuggestionDismiss } from "@/hooks/useAiSuggestionDismiss";
import { useMusicStore } from "@/store/useMusicStore";
import type { AiSuggestion, AiSuggestionCategory } from "@/types/aiSuggestions";
import { AI_SUGGESTION_CATEGORY_LABELS } from "@/types/aiSuggestions";

const CATEGORY_ORDER: AiSuggestionCategory[] = [
  "harmony",
  "counterpoint",
  "orchestration",
  "form",
];

function ScoreSuggestionCard({
  suggestion,
  isPreviewing,
  isExplaining,
  applyEnabled,
  applyReason,
  onPreview,
  onApply,
  onIgnore,
  onExplain,
}: {
  suggestion: AiSuggestion;
  isPreviewing: boolean;
  isExplaining: boolean;
  applyEnabled: boolean;
  applyReason?: string;
  onPreview: () => void;
  onApply: () => void;
  onIgnore: () => void;
  onExplain: () => void;
}) {
  return (
    <li className="rounded-lg border border-[#333] bg-[#141414] px-3 py-2.5">
      <p className="text-[9px] font-bold uppercase tracking-wider text-[#666]">
        Suggested harmonic action
      </p>
      <p className="mt-1 text-[12px] font-semibold leading-snug text-[#eee]">
        {suggestion.actionSummary}
      </p>
      <p className="mt-0.5 font-mono text-[9px] text-[#777]">
        {formatMeasureRange(suggestion.measureRange)}
      </p>

      {isPreviewing && suggestion.beforeAfter && (
        <div className="mt-2 rounded border border-[#2a2a2a] bg-[#0f0f0f] p-2 text-[10px]">
          <p className="text-[8px] font-bold uppercase text-[#666]">Preview (non-destructive)</p>
          <p className="mt-1 text-[#aaa]">{suggestion.beforeAfter.before}</p>
          <p className="my-0.5 text-center text-[#555]">↓</p>
          <p className="font-semibold text-[#ddd]">{suggestion.beforeAfter.after}</p>
        </div>
      )}

      <div className="mt-2">
        <p className="text-[8px] font-bold uppercase text-[#666]">Reason</p>
        <ul className="mt-0.5 list-inside list-disc text-[10px] leading-snug text-[#aaa]">
          {suggestion.reasonBullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
      </div>

      <p className="mt-1.5 text-[9px] text-[#888]">
        Confidence:{" "}
        <span className="font-semibold text-[#ccc]">
          {confidenceLabel(suggestion.confidence)}
        </span>
      </p>

      {isExplaining && (
        <p className="mt-2 rounded border border-[#2a2a2a] bg-[#0a0a0a] p-2 text-[10px] leading-snug text-[#ccc]">
          {suggestion.explain}
        </p>
      )}

      <div className="mt-2 flex flex-wrap gap-1">
        <ActionBtn label={isPreviewing ? "Hide" : "Preview"} onClick={onPreview} tone="muted" />
        <ActionBtn
          label="Apply"
          onClick={onApply}
          tone="primary"
          disabled={!applyEnabled}
          title={applyReason}
        />
        <ActionBtn label="Ignore" onClick={onIgnore} tone="muted" />
        <ActionBtn
          label={isExplaining ? "Hide" : "Explain"}
          onClick={onExplain}
          tone="accent"
        />
      </div>
    </li>
  );
}

function ActionBtn({
  label,
  onClick,
  tone,
  disabled,
  title,
}: {
  label: string;
  onClick: () => void;
  tone: "primary" | "muted" | "accent";
  disabled?: boolean;
  title?: string;
}) {
  const styles = {
    primary: { backgroundColor: ACCENT.ai, color: "#fff", border: "transparent" },
    muted: { backgroundColor: "#1a1a1a", color: "#aaa", border: "#333" },
    accent: { backgroundColor: "#1a1a1a", color: ACCENT_MUTED.ai, border: "#333" },
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={styles}
      className="rounded border px-2 py-1 text-[9px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
    >
      {label}
    </button>
  );
}

export function useScoreHarmonySuggestions() {
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);

  const input = useMemo(
    () => ({
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      mixerLevels,
      harmonySystemId,
    }),
    [tracks, globalSettings, measureChords, timeSignature, mixerLevels, harmonySystemId]
  );

  const { dismissedIds } = useAiSuggestionDismiss();

  return useMemo(
    () =>
      generateUnifiedAiSuggestions(input).filter((s) => !dismissedIds.includes(s.id)),
    [input, dismissedIds]
  );
}

export function ScoreHarmonySuggestions() {
  const aiConductor = useMusicStore((s) => s.aiConductor);
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const pushHistory = useMusicStore((s) => s.pushHistory);
  const applyHarmonicRecommendation = useMusicStore((s) => s.applyHarmonicRecommendation);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);

  const { dismiss } = useAiSuggestionDismiss();
  const suggestions = useScoreHarmonySuggestions();

  const [previewScope, setPreviewScope] = useState<{ fp: string; id: string | null }>({
    fp: "",
    id: null,
  });
  const [explainScope, setExplainScope] = useState<{ fp: string; id: string | null }>({
    fp: "",
    id: null,
  });
  const [collapsed, setCollapsed] = useState(false);

  const input = useMemo(
    () => ({
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      mixerLevels,
      harmonySystemId,
    }),
    [tracks, globalSettings, measureChords, timeSignature, mixerLevels, harmonySystemId]
  );

  const applyState = useMemo(
    () => ({
      tracks,
      measureChords,
      mixerLevels,
      globalSettings,
      timeSignature,
      activeMeasure,
    }),
    [tracks, measureChords, mixerLevels, globalSettings, timeSignature, activeMeasure]
  );

  const fingerprint = useMemo(() => compositionFingerprint(input), [input]);
  const previewId = previewScope.fp === fingerprint ? previewScope.id : null;
  const explainId = explainScope.fp === fingerprint ? explainScope.id : null;

  const setPreviewId = useCallback(
    (next: string | null | ((current: string | null) => string | null)) => {
      setPreviewScope((current) => {
        const resolved =
          typeof next === "function"
            ? next(current.fp === fingerprint ? current.id : null)
            : next;
        return { fp: fingerprint, id: resolved };
      });
    },
    [fingerprint]
  );

  const setExplainId = useCallback(
    (next: string | null | ((current: string | null) => string | null)) => {
      setExplainScope((current) => {
        const resolved =
          typeof next === "function"
            ? next(current.fp === fingerprint ? current.id : null)
            : next;
        return { fp: fingerprint, id: resolved };
      });
    },
    [fingerprint]
  );

  useEffect(() => {
    clearHarmonyPreviewOverlay();
  }, [fingerprint]);

  const grouped = useMemo(() => {
    const map = new Map<AiSuggestionCategory, AiSuggestion[]>();
    for (const category of CATEGORY_ORDER) map.set(category, []);
    for (const suggestion of suggestions) {
      map.get(suggestion.category)?.push(suggestion);
    }
    return map;
  }, [suggestions]);

  const handlePreview = useCallback(
    (suggestion: AiSuggestion) => {
      if (previewId === suggestion.id) {
        setPreviewId(null);
        clearHarmonyPreviewOverlay();
        return;
      }
      const overlay = buildHarmonyPreviewOverlay(suggestion, applyState);
      if (overlay) {
        setHarmonyPreviewOverlay(overlay);
        setPreviewId(suggestion.id);
        jumpToMeasure(suggestion.measureRange[0]);
      } else {
        setPreviewId(suggestion.id);
      }
    },
    [applyState, previewId, jumpToMeasure]
  );

  const handleApply = useCallback(
    (suggestion: AiSuggestion) => {
      const gate = canApplyHarmonySuggestion(suggestion, applyState);
      if (!gate.enabled) return;

      if (suggestion.harmonicRec) {
        applyHarmonicRecommendation(suggestion.harmonicRec);
      } else {
        pushHistory();
        const patched = applyUnifiedSuggestion(suggestion, applyState);
        useMusicStore.setState({
          tracks: patched.tracks,
          measureChords: patched.measureChords,
          mixerLevels: patched.mixerLevels,
          globalSettings: patched.globalSettings,
        });
        useMusicStore.getState().runValidation();
      }
      setPreviewId(null);
      clearHarmonyPreviewOverlay();
      dismiss(suggestion.id, suggestion.title);
    },
    [applyState, applyHarmonicRecommendation, dismiss, pushHistory]
  );

  const handleIgnore = useCallback(
    (suggestion: AiSuggestion) => {
      dismiss(suggestion.id, suggestion.title);
      if (previewId === suggestion.id) {
        setPreviewId(null);
        clearHarmonyPreviewOverlay();
      }
      if (explainId === suggestion.id) setExplainId(null);
    },
    [dismiss, explainId, previewId]
  );

  const handleExplain = useCallback((suggestion: AiSuggestion) => {
    setExplainId((current) => (current === suggestion.id ? null : suggestion.id));
    runInspectorExplain("chord", `${suggestion.title} · ${suggestion.actionSummary}`);
    jumpToMeasure(suggestion.measureRange[0]);
  }, [jumpToMeasure]);

  if (!aiConductor || suggestions.length === 0) return null;

  return (
    <section
      className={`shrink-0 border-b border-[#333] bg-[#121212] ${aiChromeContainerPointerClassName()}`}
      aria-label="Score harmony AI suggestions"
      data-score-pointer-layer={SCORE_POINTER_LAYER.aiChrome}
    >
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2 ${aiChromeInteractivePointerClassName()}`}
      >
        <div className="flex items-center gap-2">
          <span
            className="text-[10px] font-bold uppercase tracking-wider"
            style={{ color: ACCENT_MUTED.ai }}
          >
            AI Suggestions
          </span>
          <span className="text-[9px] text-[#666]">{suggestions.length} actionable</span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="text-[9px] text-[#888] hover:text-[#ccc]"
        >
          {collapsed ? "Expand" : "Collapse"}
        </button>
      </div>

      {!collapsed && (
        <div
          className={`max-h-[220px] overflow-y-auto overflow-x-hidden px-3 pb-3 ${aiChromeInteractivePointerClassName()}`}
        >
          {CATEGORY_ORDER.map((category) => {
            const items = grouped.get(category) ?? [];
            if (items.length === 0) return null;
            return (
              <div key={category} className="mb-3 last:mb-0">
                <h3
                  className="mb-1.5 text-[8px] font-bold uppercase tracking-widest"
                  style={{ color: ACCENT_MUTED.ai }}
                >
                  {AI_SUGGESTION_CATEGORY_LABELS[category]}
                </h3>
                <ul className="space-y-2">
                  {items.slice(0, 3).map((suggestion) => {
                    const gate = canApplyHarmonySuggestion(suggestion, applyState);
                    return (
                      <ScoreSuggestionCard
                        key={suggestion.id}
                        suggestion={suggestion}
                        isPreviewing={previewId === suggestion.id}
                        isExplaining={explainId === suggestion.id}
                        applyEnabled={gate.enabled}
                        applyReason={gate.reason}
                        onPreview={() => handlePreview(suggestion)}
                        onApply={() => handleApply(suggestion)}
                        onIgnore={() => handleIgnore(suggestion)}
                        onExplain={() => handleExplain(suggestion)}
                      />
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
