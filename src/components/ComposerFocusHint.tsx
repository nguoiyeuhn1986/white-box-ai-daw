"use client";

import { useEffect, useState } from "react";
import { ComposerFocusToggle } from "@/components/ComposerFocusToggle";
import { useComposerFocus } from "@/hooks/useComposerFocus";

const HINT_KEY = "white-box-composer-focus-hint-seen";

export function ComposerFocusHint() {
  const { active } = useComposerFocus();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (active) {
      setVisible(false);
      return;
    }
    try {
      setVisible(localStorage.getItem(HINT_KEY) !== "1");
    } catch {
      setVisible(true);
    }
  }, [active]);

  if (!visible || active) return null;

  const dismiss = () => {
    setVisible(false);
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
        <kbd className="rounded border border-[#555] bg-[#1a1a1a] px-1 font-mono text-[10px] text-[#eee]">
          F
        </kbd>
      </p>
      <div className="flex items-center gap-2">
        <ComposerFocusToggle compact />
        <button
          type="button"
          onClick={dismiss}
          className="rounded px-2 py-1 text-[10px] text-[#888] hover:bg-[#333] hover:text-white"
        >
          Đã hiểu
        </button>
      </div>
    </div>
  );
}
