"use client";

import { HarmonyFramework } from "@/components/HarmonyFramework";
import { HarmonyDetailedChordTimeline } from "@/components/HarmonyDetailedChordTimeline";

export function HarmonyWorkspace() {
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[#121212]">
      <HarmonyDetailedChordTimeline />
      <HarmonyFramework />
    </main>
  );
}
