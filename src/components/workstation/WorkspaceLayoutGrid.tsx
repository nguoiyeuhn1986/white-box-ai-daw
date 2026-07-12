"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { CompositionTimeline } from "@/components/CompositionTimeline";
import { HarmonyTimeline } from "@/components/HarmonyTimeline";
import { LeftPanel } from "@/components/LeftPanel";
import { CompositionInspector } from "@/components/CompositionInspector";
import { ProjectExplorer } from "@/components/ProjectExplorer";
import { TaskCenter } from "@/components/TaskCenter";
import { VersionManager } from "@/components/VersionManager";
import { ProductionDock } from "@/components/workstation/ProductionDock";
import {
  DockPanelChrome,
  FloatingPanel,
  PanelResizeDivider,
} from "@/components/workstation/DockPanel";
import { EditScopeBanner } from "@/components/workstation/EditScopeBanner";
import { useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { useWorkstationPanel } from "@/hooks/useWorkstationPanel";
import { useWorkspaceView } from "@/hooks/useWorkspaceView";
import {
  dockWorkspacePanel,
  floatWorkspacePanel,
  hydrateWorkspaceLayout,
  isProductionDockVisible,
  setWorkspaceDimension,
  setWorkspacePanelFloatRect,
  setWorkspacePanelVisible,
} from "@/lib/workspaceLayoutStore";
import { setWorkstationBottomTab } from "@/lib/workstationStore";
import {
  WORKSTATION_BOTTOM_TAB_LABELS,
  workstationConfigFor,
} from "@/types/compositionWorkstation";
import {
  WORKSPACE_PANEL_LABELS,
  type WorkspacePanelId,
} from "@/types/workspaceLayout";

function TimelineDockContent() {
  const { bottomTab } = useWorkstationPanel();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  const primaryTabs = ["timeline", "harmony"] as const;
  const secondaryTabs = ["versions", "tasks", "ai"] as const;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-[#222] px-1 py-0.5">
        {primaryTabs.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setWorkstationBottomTab(tab)}
            className={`rounded px-2 py-0.5 text-[8px] font-semibold ${
              bottomTab === tab ? "text-white" : "text-[#666] hover:text-[#aaa]"
            }`}
          >
            {WORKSTATION_BOTTOM_TAB_LABELS[tab]}
          </button>
        ))}
        <div className="relative ml-auto" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => setMoreOpen((o) => !o)}
            className={`rounded px-2 py-0.5 text-[8px] font-semibold ${
              secondaryTabs.includes(bottomTab as (typeof secondaryTabs)[number])
                ? "text-white"
                : "text-[#666] hover:text-[#aaa]"
            }`}
          >
            More
          </button>
          {moreOpen && (
              <div className="absolute right-0 top-full z-50 mt-0.5 min-w-[120px] rounded border border-[#333] bg-[#1a1a1a] py-1 shadow-lg">
                {secondaryTabs.map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setWorkstationBottomTab(tab);
                      setMoreOpen(false);
                    }}
                    className={`block w-full px-2 py-1 text-left text-[8px] font-semibold hover:bg-[#252525] ${
                      bottomTab === tab ? "text-white" : "text-[#888]"
                    }`}
                  >
                    {WORKSTATION_BOTTOM_TAB_LABELS[tab]}
                  </button>
                ))}
              </div>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {bottomTab === "timeline" && <CompositionTimeline embedded />}
        {bottomTab === "harmony" && <HarmonyTimeline embedded />}
        {bottomTab === "versions" && <VersionManager embedded />}
        {bottomTab === "tasks" && <TaskCenter embedded />}
        {bottomTab === "ai" && (
          <div className="h-full overflow-y-auto">
            <LeftPanel embedded />
          </div>
        )}
      </div>
    </div>
  );
}

function DockSlot({
  panelId,
  title,
  children,
  className,
}: {
  panelId: WorkspacePanelId;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const layout = useWorkspaceLayout();
  const panel = layout.panels[panelId];

  if (!panel.visible || panel.floating) return null;

  return (
    <DockPanelChrome
      title={title}
      onFloat={() => floatWorkspacePanel(panelId)}
      onHide={() => setWorkspacePanelVisible(panelId, false)}
      className={`h-full ${className ?? ""}`}
    >
      {children}
    </DockPanelChrome>
  );
}

function FloatingLayers({ score }: { score: ReactNode }) {
  const layout = useWorkspaceLayout();

  const panels: { id: WorkspacePanelId; title: string; content: ReactNode }[] = [
    {
      id: "explorer",
      title: WORKSPACE_PANEL_LABELS.explorer,
      content: <ProjectExplorer variant="rail" />,
    },
    {
      id: "timeline",
      title: WORKSPACE_PANEL_LABELS.timeline,
      content: <TimelineDockContent />,
    },
    { id: "score", title: WORKSPACE_PANEL_LABELS.score, content: score },
    {
      id: "inspectorContext",
      title: WORKSPACE_PANEL_LABELS.inspectorContext,
      content: <CompositionInspector />,
    },
    {
      id: "inspectorAi",
      title: WORKSPACE_PANEL_LABELS.inspectorAi,
      content: <LeftPanel embedded />,
    },
    {
      id: "trackManager",
      title: "Production",
      content: <ProductionDock />,
    },
  ];

  return (
    <>
      {panels.map(({ id, title, content }) => {
        const p = layout.panels[id];
        if (!p.visible || !p.floating || !p.rect) return null;
        return (
          <FloatingPanel
            key={id}
            title={title}
            rect={p.rect}
            onMove={(patch) =>
              setWorkspacePanelFloatRect(id, { ...p.rect!, ...patch })
            }
            onResize={(patch) =>
              setWorkspacePanelFloatRect(id, { ...p.rect!, ...patch })
            }
            onDock={() => dockWorkspacePanel(id)}
            onHide={() => setWorkspacePanelVisible(id, false)}
          >
            {content}
          </FloatingPanel>
        );
      })}
    </>
  );
}

interface WorkspaceLayoutGridProps {
  score: ReactNode;
  focusMode?: boolean;
}

/**
 * VS Code–style workstation grid:
 * Explorer | Score (+ optional timeline) | Inspector
 * Production dock (tracks / mixer / automation) spans full width below.
 */
export function WorkspaceLayoutGrid({ score, focusMode = false }: WorkspaceLayoutGridProps) {
  const layout = useWorkspaceLayout();
  const { view } = useWorkspaceView();
  const modeConfig = workstationConfigFor(view);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    hydrateWorkspaceLayout();
  }, []);

  if (!mounted) {
    return (
      <div
        className="pointer-events-none min-h-0 flex-1 bg-[#121212]"
        data-app-ready="false"
        aria-hidden
      />
    );
  }

  const p = layout.panels;
  const showExplorer = !focusMode && p.explorer.visible && !p.explorer.floating;
  const showTimeline = !focusMode && p.timeline.visible && !p.timeline.floating;
  const showScore = p.score.visible && !p.score.floating;
  const ctxVisible =
    p.inspectorContext.visible && !p.inspectorContext.floating;
  const aiVisible = !focusMode && p.inspectorAi.visible && !p.inspectorAi.floating;
  const showInspector =
    modeConfig.showInspector && (ctxVisible || aiVisible);
  const showProductionDock =
    !focusMode && isProductionDockVisible() && !p.trackManager.floating;

  return (
    <>
      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
        data-app-ready="true"
      >
        {!focusMode && <EditScopeBanner />}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {showExplorer && (
            <>
              <div
                className="flex min-h-0 shrink-0 flex-col"
                style={{ width: layout.explorerWidth }}
              >
                <DockSlot panelId="explorer" title="Explorer">
                  <ProjectExplorer variant="rail" />
                </DockSlot>
              </div>
              <PanelResizeDivider
                orientation="vertical"
                onResize={(d) =>
                  setWorkspaceDimension(
                    "explorerWidth",
                    layout.explorerWidth + d
                  )
                }
              />
            </>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {showTimeline && (
              <>
                <div
                  className="shrink-0 overflow-hidden"
                  style={{ height: layout.timelineHeight }}
                >
                  <DockSlot panelId="timeline" title="Timeline">
                    <TimelineDockContent />
                  </DockSlot>
                </div>
                <PanelResizeDivider
                  orientation="horizontal"
                  onResize={(d) =>
                    setWorkspaceDimension(
                      "timelineHeight",
                      layout.timelineHeight + d
                    )
                  }
                />
              </>
            )}

            <div className="flex min-h-0 flex-1 overflow-hidden">
              {showScore && (
                <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                  <DockSlot panelId="score" title="Score Editor">
                    {score}
                  </DockSlot>
                </div>
              )}

              {showInspector && (
                <>
                  <PanelResizeDivider
                    orientation="vertical"
                    onResize={(d) =>
                      setWorkspaceDimension(
                        "inspectorWidth",
                        layout.inspectorWidth - d
                      )
                    }
                  />
                  <div
                    className="flex min-h-0 shrink-0 flex-col"
                    style={{ width: layout.inspectorWidth }}
                  >
                    {ctxVisible && (
                      <div
                        className="min-h-0 overflow-hidden"
                        style={{
                          flexGrow: aiVisible ? 1 - layout.inspectorAiRatio : 1,
                          flexShrink: 1,
                          flexBasis: 0,
                        }}
                      >
                        <DockSlot panelId="inspectorContext" title="Inspector">
                          <CompositionInspector />
                        </DockSlot>
                      </div>
                    )}
                    {ctxVisible && aiVisible && (
                      <PanelResizeDivider
                        orientation="horizontal"
                        onResize={(d) =>
                          setWorkspaceDimension(
                            "inspectorAiRatio",
                            layout.inspectorAiRatio - d / 280
                          )
                        }
                      />
                    )}
                    {aiVisible && (
                      <div
                        className="min-h-0 overflow-hidden"
                        style={{
                          flexGrow: ctxVisible ? layout.inspectorAiRatio : 1,
                          flexShrink: 1,
                          flexBasis: 0,
                        }}
                      >
                        <DockSlot panelId="inspectorAi" title="Inspector · AI">
                          <LeftPanel embedded />
                        </DockSlot>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {showProductionDock && (
              <>
                <PanelResizeDivider
                  orientation="horizontal"
                  onResize={(d) =>
                    setWorkspaceDimension(
                      "bottomHeight",
                      layout.bottomHeight - d
                    )
                  }
                />
                <div
                  className="min-h-0 shrink-0 overflow-hidden"
                  style={{ height: layout.bottomHeight }}
                >
                  <DockSlot panelId="trackManager" title="Production">
                    <ProductionDock />
                  </DockSlot>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <FloatingLayers score={score} />
    </>
  );
}

