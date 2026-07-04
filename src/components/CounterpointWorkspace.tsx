"use client";

import { CounterpointPanel } from "@/components/CounterpointPanel";

export function CounterpointWorkspace() {
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[#121212]">
      <CounterpointPanel />
    </main>
  );
}
