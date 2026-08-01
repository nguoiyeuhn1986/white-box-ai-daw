"use client";

import { useEffect, useState } from "react";
import { CompositionWorkstationShell } from "@/components/workstation/CompositionWorkstationShell";
import { useMusicStore } from "@/store/useMusicStore";

/** Root layout — delegates to the Composition Workstation shell. */
export function DAWLayout() {
  const hydrateThemeLibrary = useMusicStore((s) => s.hydrateThemeLibrary);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    hydrateThemeLibrary();
    // Resolve on the next microtask so readiness reflects completed hydration
    // without synchronously cascading a render from the effect body.
    Promise.resolve().then(() => setHydrated(true));
  }, [hydrateThemeLibrary]);

  return (
    <div data-application-ready="true" data-application-hydrated={hydrated ? "true" : "false"}>
      <CompositionWorkstationShell />
    </div>
  );
}
