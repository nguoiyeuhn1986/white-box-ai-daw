"use client";

import { useState, useSyncExternalStore } from "react";
import { ComposerFocusToggle } from "@/components/ComposerFocusToggle";
import { useComposerFocus } from "@/hooks/useComposerFocus";

const HINT_KEY = "white-box-composer-focus-hint-seen";

function readHintDismissed(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Deferred localStorage read: SSR + hydration paint both render null via the
 * mounted external-store gate so persisted "hint-seen" never mismatches AppSidebar.
 */
export function ComposerFocusHint() {
  const { active } = useComposerFocus();
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [sessionDismissed, setSessionDismissed] = useState(false);
  const storageDismissed = ready ? readHintDismissed() : false;
  const visible = ready && !active && !storageDismissed && !sessionDismissed;

  if (!visible) return null;

  const dismiss = () => {
    setSessionDismissed(true);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3d3520] bg-[#2a2418] px-3 py-2">
      <p className="text-[11px] text-[#d4c4a8]">
        <span className="font-semibold text-[#ffd166]">Focus Score Mode</span> — ẩn
        sidebar, inspector và thu gọn toolbar; khuông nhạc chiếm gần toàn màn hình. Phím tắt{" "}
        <kbd className="rounded border border-[#665530] bg-[#1f1a12] px-1 font-mono text-[10px]">
          Ctrl+Shift+F
        </kbd>
        .
      </p>
      <div className="flex items-center gap-2">
        <ComposerFocusToggle compact />
        <button
          type="button"
          onClick={dismiss}
          className="rounded border border-[#665530] px-2 py-0.5 text-[10px] text-[#d4c4a8] hover:bg-[#3d3520]"
        >
          Đã hiểu
        </button>
      </div>
    </div>
  );
}
