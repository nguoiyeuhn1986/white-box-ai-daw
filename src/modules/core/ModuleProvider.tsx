"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { KeyboardShortcut, ModuleProviderValue } from "./types";

const ModuleContext = createContext<ModuleProviderValue>({
  theme: "dark",
  reducedMotion: false,
});

const ShortcutContext = createContext<{
  register: (shortcut: KeyboardShortcut) => () => void;
} | null>(null);

export function ModuleProvider({ children }: { children: ReactNode }) {
  const reducedMotion = useMemo(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const shortcutsRef = useRef<Map<string, KeyboardShortcut>>(new Map());

  const register = useCallback((shortcut: KeyboardShortcut) => {
    shortcutsRef.current.set(shortcut.id, shortcut);
    return () => shortcutsRef.current.delete(shortcut.id);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const inField =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      for (const shortcut of shortcutsRef.current.values()) {
        if (inField && shortcut.global !== true) continue;
        const parts = shortcut.keys.toLowerCase().split("+");
        const key = parts[parts.length - 1]!;
        const needsCtrl = parts.includes("ctrl") || parts.includes("cmd");
        const needsShift = parts.includes("shift");
        const needsAlt = parts.includes("alt");
        if (event.key.toLowerCase() !== key) continue;
        if (needsCtrl !== (event.ctrlKey || event.metaKey)) continue;
        if (needsShift !== event.shiftKey) continue;
        if (needsAlt !== event.altKey) continue;
        event.preventDefault();
        shortcut.handler();
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const moduleValue = useMemo<ModuleProviderValue>(
    () => ({ theme: "dark", reducedMotion }),
    [reducedMotion]
  );

  return (
    <ModuleContext.Provider value={moduleValue}>
      <ShortcutContext.Provider value={{ register }}>
        {children}
      </ShortcutContext.Provider>
    </ModuleContext.Provider>
  );
}

export function useModuleContext(): ModuleProviderValue {
  return useContext(ModuleContext);
}

export function useModuleShortcut(shortcut: KeyboardShortcut): void {
  const ctx = useContext(ShortcutContext);
  useEffect(() => {
    if (!ctx) return;
    return ctx.register(shortcut);
  }, [ctx, shortcut.id, shortcut.keys, shortcut.handler]);
}
