"use client";

import { useEffect } from "react";
import { CompositionWorkstationShell } from "@/components/workstation/CompositionWorkstationShell";
import { useMusicStore } from "@/store/useMusicStore";

/** Root layout — delegates to the Composition Workstation shell. */
export function DAWLayout() {
  const hydrateThemeLibrary = useMusicStore((s) => s.hydrateThemeLibrary);

  useEffect(() => {
    hydrateThemeLibrary();
  }, [hydrateThemeLibrary]);

  return (
    <div data-application-ready="true">
      <CompositionWorkstationShell />
    </div>
  );
}
