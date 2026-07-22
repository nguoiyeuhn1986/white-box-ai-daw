"use client";



import { useEffect } from "react";

import { TopBar } from "@/components/TopBar";

import { AppSidebar } from "@/components/AppSidebar";

import { AnalysisWorkspace } from "@/components/AnalysisWorkspace";

import { SettingsWorkspace } from "@/components/SettingsWorkspace";

import { FocusScoreBar } from "@/components/FocusScoreBar";

import { InstrumentInspectorDrawer } from "@/components/InstrumentInspectorDrawer";

import { ModuleProvider } from "@/modules/core";
import { StatusBar } from "@/modules/statusBar";
import { ExportCenterPanel } from "@/components/ExportCenterPanel";

import { ComposerFocusHint } from "@/components/ComposerFocusHint";

import { WorkspaceLayoutGrid } from "@/components/workstation/WorkspaceLayoutGrid";

import { HarmonyWorkspace } from "@/components/HarmonyWorkspace";

import { CounterpointWorkspace } from "@/components/CounterpointWorkspace";

import { Workspace } from "@/components/Workspace";

import { useWorkspaceView } from "@/hooks/useWorkspaceView";

import { useComposerFocus } from "@/hooks/useComposerFocus";

import { useComposerFocusKeyboard } from "@/hooks/useComposerFocusKeyboard";

import { useWorkspacePanelKeyboard } from "@/hooks/useWorkspacePanelKeyboard";

import { useResponsiveWorkspace } from "@/hooks/useResponsiveWorkspace";

import { setWorkstationBottomTab, setWorkstationNavTab } from "@/lib/workstationStore";

import { workstationConfigFor } from "@/types/compositionWorkstation";



function ScoreSurface({

  view,

  composerFocus,

  layout,

}: {

  view: ReturnType<typeof useWorkspaceView>["view"];

  composerFocus: boolean;

  layout: ReturnType<typeof useWorkspaceView>["layout"];

}) {

  if (view === "harmony" && !composerFocus) {

    return <HarmonyWorkspace />;

  }

  if (view === "counterpoint" && !composerFocus) {

    return <CounterpointWorkspace />;

  }

  if (view === "settings" && !composerFocus) {

    return <SettingsWorkspace />;

  }

  if (layout.showAnalysisWorkspace) {

    return <AnalysisWorkspace />;

  }



  return <Workspace composerFocus={composerFocus} />;

}



export function CompositionWorkstationShell() {

  const { view, layout: workspaceLayout } = useWorkspaceView();

  const { active: composerFocus, layout: focusLayout } = useComposerFocus();

  const layout = composerFocus ? focusLayout : workspaceLayout;

  const modeConfig = workstationConfigFor(view);



  useResponsiveWorkspace();

  useComposerFocusKeyboard();

  useWorkspacePanelKeyboard();



  useEffect(() => {

    if (composerFocus) return;

    setWorkstationBottomTab(modeConfig.defaultBottomTab);

    setWorkstationNavTab(modeConfig.defaultNavTab);

  }, [view, composerFocus, modeConfig.defaultBottomTab, modeConfig.defaultNavTab]);



  const useProfessionalLayout =
    !composerFocus &&
    modeConfig.showBottomPanel &&
    modeConfig.showNavigator &&
    view !== "settings";

  const useGridLayout = useProfessionalLayout || composerFocus;

  return (
    <ModuleProvider>
    <div className="flex h-screen flex-col overflow-hidden bg-[#121212] text-white">

      {composerFocus ? <FocusScoreBar /> : <TopBar />}

      {!composerFocus && <ComposerFocusHint />}

      <div className="flex min-h-0 flex-1 overflow-hidden">

        {!composerFocus && <AppSidebar />}



        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">

          {useGridLayout ? (

            <WorkspaceLayoutGrid

              focusMode={composerFocus}

              score={

                <ScoreSurface

                  view={view}

                  composerFocus={composerFocus}

                  layout={layout}

                />

              }

            />

          ) : (

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">

              <ScoreSurface

                view={view}

                composerFocus={composerFocus}

                layout={layout}

              />

            </div>

          )}

        </div>

      </div>



      <InstrumentInspectorDrawer />

      <StatusBar compact={composerFocus} />
      <ExportCenterPanel />

    </div>
    </ModuleProvider>
  );
}


