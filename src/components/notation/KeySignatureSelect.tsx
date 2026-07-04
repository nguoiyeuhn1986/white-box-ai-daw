"use client";

import { useEffect, useRef, useState } from "react";
import {
  ALL_KEY_OPTIONS,
  keyToDisplayLabel,
  MAJOR_KEYS,
  MINOR_KEYS,
} from "@/lib/keyOptions";

export function KeySignatureSelect({
  value,
  onChange,
  compact = false,
}: {
  value: string;
  onChange: (key: string) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5">
      {!compact && (
        <span className="text-[9px] font-bold uppercase tracking-wide text-[#888]">
          Giáo điệu
        </span>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center justify-between gap-2 rounded border border-[#ccc] bg-white px-2 py-1 text-[11px] font-medium text-[#222] hover:bg-[#fafafa] ${
          compact ? "h-7 min-w-[72px]" : "min-w-[108px] shadow-sm"
        }`}
      >
        <span>{keyToDisplayLabel(value)}</span>
        <span className="text-[10px] text-[#888]">▾</span>
      </button>

      {open && (
        <div
          className={`absolute top-full z-50 mt-1 max-h-[280px] w-[168px] overflow-y-auto rounded-md border border-[#d4cfc4] bg-white py-1 shadow-xl ${
            compact ? "left-0" : "left-[72px]"
          }`}
        >
          <div className="px-2.5 py-1 text-[10px] font-bold text-[#666]">Trưởng</div>
          {MAJOR_KEYS.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => {
                onChange(k.value);
                setOpen(false);
              }}
              className={`block w-full px-3 py-1.5 text-left text-[11px] ${
                value === k.value
                  ? "bg-[#333] font-medium text-white"
                  : "text-[#222] hover:bg-[#f0ebe3]"
              }`}
            >
              {k.label}
            </button>
          ))}

          <div className="mt-1 border-t border-[#eee] px-2.5 py-1 text-[10px] font-bold text-[#666]">
            Thứ
          </div>
          {MINOR_KEYS.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => {
                onChange(k.value);
                setOpen(false);
              }}
              className={`block w-full px-3 py-1.5 text-left text-[11px] ${
                value === k.value
                  ? "bg-[#333] font-medium text-white"
                  : "text-[#222] hover:bg-[#f0ebe3]"
              }`}
            >
              {k.label}
            </button>
          ))}

          {!ALL_KEY_OPTIONS.some((k) => k.value === value) && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="block w-full bg-[#333] px-3 py-1.5 text-left text-[11px] font-medium text-white"
            >
              {keyToDisplayLabel(value)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function TimeSignatureSelect({
  value,
  onChange,
  compact = false,
}: {
  value: string;
  onChange: (sig: string) => void;
  compact?: boolean;
}) {
  const options = ["4/4", "3/4", "2/4", "6/8", "2/2", "3/8", "12/8"];

  return (
    <div className="flex items-center gap-1.5">
      {!compact && (
        <span className="text-[9px] font-bold uppercase tracking-wide text-[#888]">
          Nhịp
        </span>
      )}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`rounded border border-[#ccc] bg-white px-2 text-[11px] font-medium text-[#222] ${
          compact ? "h-7 min-w-[52px]" : "min-w-[56px] py-1 shadow-sm"
        }`}
      >
        {options.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
}
