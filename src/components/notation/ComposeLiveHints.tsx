"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import {
  buildComposeLiveHints,
  dominantChordSymbol,
  dominantPrepMeasure,
} from "@/lib/composeLiveHints";
import {
  applyUnifiedSuggestion,
  generateUnifiedAiSuggestions,
} from "@/lib/unifiedAiSuggestions";
import { ACCENT, ACCENT_MUTED, SPACING } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";

const DISMISS_KEY = "white-box-dismissed-hints";

const TONE_ICON: Record<string, string> = {
  ok: "✓",
  warn: "⚠",
  suggest: "💡",
};

function toneAccent(tone: string): string {
  switch (tone) {
    case "ok":
      return ACCENT.success;
    case "warn":
      return ACCENT.warning;
    default:
      return ACCENT.ai;
  }
}

function readDismissed(): Set<string> {
  if (typeof sessionStorage === "undefined") return new Set();
  try {
    const raw = sessionStorage.getItem(DISMISS_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function persistDismissed(ids: Set<string>) {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(DISMISS_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

export function ComposeLiveHints() {
  const aiConductor = useMusicStore((s) => s.aiConductor);
  const tracks = useMusicStore((s) => s.tracks);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const mixerLevels = useMusicStore((s) => s.mixerLevels);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const setMeasureChord = useMusicStore((s) => s.setMeasureChord);
  const pushHistory = useMusicStore((s) => s.pushHistory);
  const applyHarmonicRecommendation = useMusicStore((s) => s.applyHarmonicRecommendation);
  const fixNote = useMusicStore((s) => s.fixNote);
  const runValidation = useMusicStore((s) => s.runValidation);

  // SSR + hydration: empty dismiss set. After mounted gate, read sessionStorage
  // (same deferred pattern as ComposerFocusHint — never via useState lazy init).
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [extraDismissed, setExtraDismissed] = useState<Set<string>>(() => new Set());
  const dismissed = useMemo(() => {
    const storageDismissed = ready ? readDismissed() : new Set<string>();
    if (extraDismissed.size === 0) return storageDismissed;
    return new Set([...storageDismissed, ...extraDismissed]);
  }, [extraDismissed, ready]);

  const hintInput = useMemo(
    () => ({
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      mixerLevels,
      harmonySystemId,
      validationIssues,
      activeMeasure,
    }),
    [
      tracks,
      globalSettings,
      measureChords,
      timeSignature,
      mixerLevels,
      harmonySystemId,
      validationIssues,
      activeMeasure,
    ]
  );

  const hints = useMemo(
    () =>
      buildComposeLiveHints(hintInput).filter((h) => !dismissed.has(h.id)),
    [hintInput, dismissed]
  );

  const dismissHint = useCallback((id: string) => {
    setExtraDismissed((prev) => {
      const next = new Set(prev);
      next.add(id);
      const merged = new Set([...readDismissed(), ...next]);
      persistDismissed(merged);
      return next;
    });
  }, []);

  const applyHint = useCallback(
    (id: string) => {
      if (id === "voice-leading") {
        const issue = validationIssues[0];
        if (issue) {
          pushHistory();
          fixNote(issue);
          runValidation();
        }
        dismissHint(id);
        return;
      }

      if (id === "dominant-prep" || id === "v7-suggest") {
        pushHistory();
        const prep = dominantPrepMeasure(hintInput);
        setMeasureChord(prep, dominantChordSymbol(globalSettings.key || "C"));
        dismissHint(id);
        return;
      }

      if (id.startsWith("ai-")) {
        const suggestionId = id.replace(/^ai-/, "");
        const suggestions = generateUnifiedAiSuggestions({
          tracks,
          globalSettings,
          measureChords,
          timeSignature,
          mixerLevels,
          harmonySystemId: harmonySystemId as never,
        });
        const match = suggestions.find((s) => s.id === suggestionId);
        if (match) {
          pushHistory();
          if (match.harmonicRec) {
            applyHarmonicRecommendation(match.harmonicRec);
          } else {
            const patched = applyUnifiedSuggestion(match, {
              tracks,
              measureChords,
              mixerLevels,
              globalSettings,
              timeSignature,
            });
            useMusicStore.setState({
              tracks: patched.tracks,
              measureChords: patched.measureChords,
              mixerLevels: patched.mixerLevels,
              globalSettings: patched.globalSettings,
            });
            runValidation();
          }
        }
        dismissHint(id);
      }
    },
    [
      applyHarmonicRecommendation,
      dismissHint,
      fixNote,
      globalSettings,
      harmonySystemId,
      hintInput,
      measureChords,
      mixerLevels,
      pushHistory,
      runValidation,
      setMeasureChord,
      timeSignature,
      tracks,
      validationIssues,
    ]
  );

  if (!aiConductor || hints.length === 0) return null;

  return (
    <section
      className="shrink-0 border-b-2 px-3 py-3"
      style={{
        borderColor: `${ACCENT.ai}55`,
        background: `linear-gradient(135deg, ${ACCENT.ai}18 0%, #1a1428 45%, #141414 100%)`,
      }}
    >
      <div className="mb-3 flex items-center gap-2">
        <span
          className="flex h-7 w-7 items-center justify-center rounded-lg text-sm shadow-sm"
          style={{
            backgroundColor: `${ACCENT.ai}33`,
            color: ACCENT_MUTED.ai,
          }}
          aria-hidden
        >
          ✦
        </span>
        <div>
          <h3
            className="text-[12px] font-bold uppercase tracking-wider"
            style={{ color: ACCENT_MUTED.ai }}
          >
            AI Suggestions
          </h3>
          <p className="text-[10px] text-[#888]">
            Gợi ý thời gian thực khi viết nhạc
          </p>
        </div>
      </div>

      <ul className="space-y-2" style={{ gap: SPACING.cardGap }}>
        {hints.map((hint) => {
          const accent = toneAccent(hint.tone);
          return (
            <li
              key={hint.id}
              className="rounded-xl border px-3 py-2.5"
              style={{
                borderColor: `${accent}44`,
                backgroundColor: "rgba(20,20,20,0.85)",
              }}
            >
              <div className="flex items-start gap-2">
                <span
                  className="mt-0.5 shrink-0 text-sm font-bold"
                  style={{ color: accent }}
                  aria-hidden
                >
                  {TONE_ICON[hint.tone]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium leading-snug text-[#eee]">
                    {hint.message}
                  </p>
                  {hint.actionable && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => applyHint(hint.id)}
                        className="rounded-md px-3 py-1 text-[10px] font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
                        style={{ backgroundColor: ACCENT.ai }}
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => dismissHint(hint.id)}
                        className="rounded-md border border-[#444] bg-[#1a1a1a] px-3 py-1 text-[10px] font-medium text-[#aaa] hover:border-[#555] hover:text-[#ddd]"
                      >
                        Ignore
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
