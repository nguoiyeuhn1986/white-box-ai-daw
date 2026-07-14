"use client";

import { useCallback, useMemo, useState } from "react";

import {
  applyUnifiedSuggestion,
  compositionFingerprint,
  generateUnifiedAiSuggestions,
} from "@/lib/unifiedAiSuggestions";
import { formatMeasureRange } from "@/lib/aiSuggestionMetadata";
import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";
import { useAiSuggestionDismiss } from "@/hooks/useAiSuggestionDismiss";
import { useMusicStore } from "@/store/useMusicStore";
import { WorkspaceCard, WorkspaceSection } from "@/components/ui/WorkspaceSection";
import type {
  AiSuggestion,
  AiSuggestionBeforeAfter,
  AiSuggestionCategory,
} from "@/types/aiSuggestions";
import { AI_SUGGESTION_CATEGORY_LABELS } from "@/types/aiSuggestions";

const CATEGORY_ORDER: AiSuggestionCategory[] = [
  "harmony",
  "counterpoint",
  "orchestration",
  "form",
];

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const tone =
    confidence >= 80 ? "#6ee7a0" : confidence >= 60 ? "#fbbf24" : "#888";
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide"
      style={{ backgroundColor: `${tone}18`, color: tone }}
      title={`${confidence}% confidence`}
    >
      {confidence}% confidence
    </span>
  );
}

function BeforeAfterPreview({ diff }: { diff: AiSuggestionBeforeAfter }) {
  return (
    <div className="mb-3 rounded-lg border border-[#2a2a2a] bg-[#0f0f0f] p-3">
      <p className="mb-2 text-[9px] font-bold uppercase tracking-wider text-[#666]">
        Preview · {diff.label}
      </p>
      <div className="space-y-2 font-mono text-[11px] leading-relaxed">
        <div>
          <span className="text-[9px] font-semibold uppercase text-[#666]">Before</span>
          <p className="mt-0.5 text-[#bbb]">{diff.before}</p>
        </div>
        <p className="py-0.5 text-center text-[#666]" aria-hidden>
          ↓
        </p>
        <div>
          <span
            className="text-[9px] font-semibold uppercase"
            style={{ color: ACCENT.ai }}
          >
            After
          </span>
          <p className="mt-0.5 font-semibold text-[#ddd]">{diff.after}</p>
        </div>
      </div>
    </div>
  );
}

function SuggestionCard({
  suggestion,
  isPreviewing,
  isExplaining,
  onPreview,
  onApply,
  onIgnore,
  onExplain,
}: {
  suggestion: AiSuggestion;
  isPreviewing: boolean;
  isExplaining: boolean;
  onPreview: () => void;
  onApply: () => void;
  onIgnore: () => void;
  onExplain: () => void;
}) {
  return (
    <WorkspaceCard>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#eee]">{suggestion.title}</h3>
        <ConfidenceBadge confidence={suggestion.confidence} />
      </div>

      <p className="mb-2 text-[12px] font-medium leading-snug text-[#ddd]">
        {suggestion.actionSummary}
      </p>

      <p className="mb-3 font-mono text-[10px] text-[#777]">
        Measures: {formatMeasureRange(suggestion.measureRange)}
      </p>

      {isPreviewing && suggestion.beforeAfter && (
        <BeforeAfterPreview diff={suggestion.beforeAfter} />
      )}

      <div className="mb-3">
        <p className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#666]">
          Reason
        </p>
        <ul className="list-inside list-disc space-y-0.5 text-[11px] leading-snug text-[#aaa]">
          {suggestion.reasonBullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
      </div>

      {isExplaining && (
        <div className="mb-3 rounded border border-[#2a2a2a] bg-[#121212] p-3">
          <p className="text-[11px] leading-snug text-[#ccc]">{suggestion.explain}</p>
        </div>
      )}

      <div className="grid grid-cols-4 gap-2">
        <ActionButton
          label={isPreviewing ? "Hide" : "Preview"}
          onClick={onPreview}
          variant={isPreviewing ? "accent" : "muted"}
        />
        <ActionButton label="Apply" onClick={onApply} variant="primary" />
        <ActionButton label="Ignore" onClick={onIgnore} variant="muted" />
        <ActionButton
          label={isExplaining ? "Hide" : "Explain"}
          onClick={onExplain}
          variant={isExplaining ? "accent" : "muted"}
        />
      </div>
    </WorkspaceCard>
  );
}

function ActionButton({
  label,
  onClick,
  variant = "default",
}: {
  label: string;
  onClick: () => void;
  variant?: "default" | "muted" | "primary" | "accent";
}) {
  const styles = {
    default: "border-[#333] bg-[#1a1a1a] text-[#ccc] hover:border-[#444]",
    muted: "border-[#2a2a2a] bg-[#141414] text-[#aaa] hover:text-[#ddd]",
    primary: "border-transparent text-white hover:opacity-90",
    accent: "border-[#333] bg-[#1a1a1a] text-[#ddd]",
  };

  const primaryStyle =
    variant === "primary" ? { backgroundColor: ACCENT.ai, borderColor: ACCENT.ai } : undefined;

  return (
    <button
      type="button"
      onClick={onClick}
      style={primaryStyle}
      className={`rounded border px-2 py-1.5 text-[10px] font-semibold transition-colors ${styles[variant]}`}
    >
      {label}
    </button>
  );
}

function CategorySection({
  category,
  suggestions,
  previewId,
  explainId,
  onPreview,
  onApply,
  onIgnore,
  onExplain,
}: {
  category: AiSuggestionCategory;
  suggestions: AiSuggestion[];
  previewId: string | null;
  explainId: string | null;
  onPreview: (id: string) => void;
  onApply: (s: AiSuggestion) => void;
  onIgnore: (s: AiSuggestion) => void;
  onExplain: (id: string) => void;
}) {
  if (suggestions.length === 0) return null;

  return (
    <section className="space-y-3">
      <h3
        className="text-[10px] font-bold uppercase tracking-widest"
        style={{ color: ACCENT_MUTED.ai }}
      >
        {AI_SUGGESTION_CATEGORY_LABELS[category]}
      </h3>
      {suggestions.map((suggestion) => (
        <SuggestionCard
          key={suggestion.id}
          suggestion={suggestion}
          isPreviewing={previewId === suggestion.id}
          isExplaining={explainId === suggestion.id}
          onPreview={() => onPreview(suggestion.id)}
          onApply={() => onApply(suggestion)}
          onIgnore={() => onIgnore(suggestion)}
          onExplain={() => onExplain(suggestion.id)}
        />
      ))}
    </section>
  );
}

export function AiSuggestionsPanel({
  prominent = false,
  variant = "default",
  fill = false,
}: {
  prominent?: boolean;
  variant?: "default" | "rail";
  fill?: boolean;
}) {
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const pushHistory = useMusicStore((s) => s.pushHistory);
  const applyHarmonicRecommendation = useMusicStore((s) => s.applyHarmonicRecommendation);

  const { dismissedIds, dismiss } = useAiSuggestionDismiss();
  const [previewScope, setPreviewScope] = useState<{ fp: string; id: string | null }>({
    fp: "",
    id: null,
  });
  const [explainScope, setExplainScope] = useState<{ fp: string; id: string | null }>({
    fp: "",
    id: null,
  });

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

  const suggestions = useMemo(
    () =>
      generateUnifiedAiSuggestions(input).filter((s) => !dismissedIds.includes(s.id)),
    [input, dismissedIds]
  );

  const grouped = useMemo(() => {
    const map = new Map<AiSuggestionCategory, AiSuggestion[]>();
    for (const category of CATEGORY_ORDER) {
      map.set(category, []);
    }
    for (const suggestion of suggestions) {
      map.get(suggestion.category)?.push(suggestion);
    }
    return map;
  }, [suggestions]);

  const applyState = useMemo(
    () => ({
      tracks,
      measureChords,
      mixerLevels,
      globalSettings,
      timeSignature,
    }),
    [tracks, measureChords, mixerLevels, globalSettings, timeSignature]
  );

  const handleApply = (suggestion: AiSuggestion) => {
    pushHistory();
    if (suggestion.harmonicRec) {
      applyHarmonicRecommendation(suggestion.harmonicRec);
      return;
    }
    const patched = applyUnifiedSuggestion(suggestion, applyState);
    useMusicStore.setState({
      tracks: patched.tracks,
      measureChords: patched.measureChords,
      mixerLevels: patched.mixerLevels,
      globalSettings: patched.globalSettings,
    });
    useMusicStore.getState().runValidation();
    setPreviewId(null);
  };

  const handleIgnore = (suggestion: AiSuggestion) => {
    dismiss(suggestion.id, suggestion.title);
    if (previewId === suggestion.id) setPreviewId(null);
    if (explainId === suggestion.id) setExplainId(null);
  };

  const togglePreview = (id: string) => {
    setPreviewId((current) => (current === id ? null : id));
  };

  const toggleExplain = (id: string) => {
    setExplainId((current) => (current === id ? null : id));
  };

  const isRail = variant === "rail";

  const content = (
    <>
      {!isRail && (
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2
              className="text-sm font-bold uppercase tracking-widest"
              style={{ color: ACCENT_MUTED.ai }}
            >
              AI Suggestions
            </h2>
            <p className="mt-1 text-[10px] text-[#888]">
              Harmony · counterpoint · orchestration · form — ranked by confidence
            </p>
          </div>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-mono"
            style={{ backgroundColor: `${ACCENT.ai}22`, color: ACCENT_MUTED.ai }}
          >
            {suggestions.length}
          </span>
        </div>
      )}

      <div
        className={`flex flex-col gap-6 ${
          fill || isRail ? "min-h-0 flex-1 overflow-y-auto" : prominent ? "max-h-[420px]" : "max-h-72"
        } overflow-y-auto`}
      >
        {suggestions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#333] p-5 text-center text-[11px] text-[#666]">
            No suggestions yet — add chords or orchestral material to unlock ranked ideas.
          </p>
        ) : (
          CATEGORY_ORDER.map((category) => (
            <CategorySection
              key={category}
              category={category}
              suggestions={grouped.get(category) ?? []}
              previewId={previewId}
              explainId={explainId}
              onPreview={togglePreview}
              onApply={handleApply}
              onIgnore={handleIgnore}
              onExplain={toggleExplain}
            />
          ))
        )}
      </div>
    </>
  );

  if (fill) {
    return (
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden p-5">
        {content}
      </section>
    );
  }

  if (isRail) {
    return <section className="p-5">{content}</section>;
  }

  if (prominent) {
    return (
      <WorkspaceSection title="AI Suggestions" accent="ai">
        {content}
      </WorkspaceSection>
    );
  }

  return <section className="ui-section">{content}</section>;
}
