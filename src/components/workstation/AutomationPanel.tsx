"use client";

/** CC automation lanes — placeholder for volume/expression/pan envelopes. */
export function AutomationPanel() {
  return (
    <div className="flex h-full flex-col p-3 text-[11px] text-[#888]">
      <p className="mb-2 font-semibold uppercase tracking-wider text-[#666]">
        Automation
      </p>
      <p className="leading-relaxed">
        Draw volume, expression, and pan curves per track. Select a track in the
        Track Manager, then choose a lane to edit.
      </p>
      <ul className="mt-3 space-y-1 font-mono text-[10px] text-[#555]">
        <li>· Volume (CC7)</li>
        <li>· Expression (CC11)</li>
        <li>· Modulation (CC1)</li>
        <li>· Pan (CC10)</li>
      </ul>
    </div>
  );
}
