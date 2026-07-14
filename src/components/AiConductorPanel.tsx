"use client";



import { useEffect, useMemo, useState } from "react";

import {

  analyzeConductorIssues,

  buildConductorCompare,

  conductorFingerprint,

} from "@/lib/aiConductor";

import { ACCENT, ACCENT_MUTED } from "@/lib/designTokens";

import { useMusicStore } from "@/store/useMusicStore";

import { AiConductorCompareModal } from "@/components/AiConductorCompareModal";

import { WorkspaceCard } from "@/components/ui/WorkspaceSection";

import type {

  ConductorCommentKind,

  ConductorCompareSnapshot,

  ConductorIssue,

} from "@/types/aiConductor";



function ConductorIssueCard({

  issue,

  onApply,

  onCompare,

  onDismiss,

}: {

  issue: ConductorIssue;

  onApply: (issue: ConductorIssue) => void;

  onCompare: (issue: ConductorIssue) => void;

  onDismiss: (id: ConductorCommentKind) => void;

}) {

  return (

    <WorkspaceCard className="min-w-[280px] max-w-md shrink-0">

      <div className="mb-3 flex items-start justify-between gap-2">

        <h3

          className="text-[10px] font-bold uppercase tracking-widest"

          style={{ color: ACCENT_MUTED.ai }}

        >

          Issue

        </h3>

        <button

          type="button"

          onClick={() => onDismiss(issue.id)}

          className="text-[10px] text-[#666] hover:text-[#ccc]"

          title="Dismiss issue"

          aria-label="Dismiss"

        >

          ✕

        </button>

      </div>



      <dl className="space-y-2 text-[11px]">

        <div>

          <dt className="text-[8px] font-medium uppercase tracking-wider text-[#666]">

            Problem

          </dt>

          <dd className="font-semibold text-[#eee]">{issue.problem}</dd>

        </div>

        <div>

          <dt className="text-[8px] font-medium uppercase tracking-wider text-[#666]">

            Reason

          </dt>

          <dd className="text-[#bbb]">{issue.reason}</dd>

        </div>

        <div>

          <dt className="mb-1 text-[8px] font-medium uppercase tracking-wider text-[#666]">

            Suggested Fix

          </dt>

          <dd>

            <ul className="space-y-1">

              {issue.suggestedFixes.map((fix) => (

                <li key={fix} className="flex items-start gap-1.5 text-[#aaa]">

                  <span className="text-[#666]">•</span>

                  <span>{fix}</span>

                </li>

              ))}

            </ul>

          </dd>

        </div>

      </dl>



      <div className="mt-4 flex gap-2">

        <button

          type="button"

          onClick={() => onApply(issue)}

          className="flex-1 rounded px-2 py-1.5 text-[10px] font-semibold text-white hover:opacity-90"

          style={{ backgroundColor: ACCENT.ai }}

        >

          Apply

        </button>

        <button

          type="button"

          onClick={() => onCompare(issue)}

          className="flex-1 rounded border border-[#333] bg-[#1a1a1a] px-2 py-1.5 text-[10px] font-semibold text-[#aaa] hover:text-[#ddd]"

        >

          Compare

        </button>

      </div>

    </WorkspaceCard>

  );

}



export function AiConductorPanel({ embedded = false }: { embedded?: boolean }) {

  const aiConductor = useMusicStore((s) => s.aiConductor);

  const tracks = useMusicStore((s) => s.tracks);

  const globalSettings = useMusicStore((s) => s.globalSettings);

  const measureChords = useMusicStore((s) => s.measureChords);

  const timeSignature = useMusicStore((s) => s.timeSignature);

  const mixerLevels = useMusicStore((s) => s.mixerLevels);

  const applyConductorFix = useMusicStore((s) => s.applyConductorFix);

  const pushHistory = useMusicStore((s) => s.pushHistory);



  const [session, setSession] = useState<{
    fp: string;
    dismissed: ConductorCommentKind[];
    compare: ConductorCompareSnapshot | null;
  }>({ fp: "", dismissed: [], compare: null });



  const input = useMemo(

    () => ({

      tracks,

      globalSettings,

      measureChords,

      timeSignature,

      mixerLevels,

    }),

    [tracks, globalSettings, measureChords, timeSignature, mixerLevels]

  );



  const fingerprint = useMemo(() => conductorFingerprint(input), [input]);
  const dismissed = session.fp === fingerprint ? session.dismissed : [];
  const compare = session.fp === fingerprint ? session.compare : null;



  const issues = useMemo(() => {

    if (!aiConductor) return [];

    return analyzeConductorIssues(input).filter((c) => !dismissed.includes(c.id));

  }, [aiConductor, input, dismissed]);



  function handleApply(issue: ConductorIssue) {

    pushHistory();

    applyConductorFix(issue.fixKind);

    setSession((current) => ({
      fp: fingerprint,
      dismissed: (current.fp === fingerprint ? current.dismissed : []).includes(issue.id)
        ? current.fp === fingerprint
          ? current.dismissed
          : []
        : [...(current.fp === fingerprint ? current.dismissed : []), issue.id],
      compare: null,
    }));

  }



  function handleCompare(issue: ConductorIssue) {

    setSession({
      fp: fingerprint,
      dismissed: session.fp === fingerprint ? session.dismissed : [],
      compare: buildConductorCompare(issue, {
        tracks,
        measureChords,
        mixerLevels,
        globalSettings,
        timeSignature,
      }),
    });

  }



  if (!aiConductor) return null;



  return (

    <section className={embedded ? "p-5" : "ui-section"}>

      <div className="mb-4 flex items-center justify-between">

        <div className="flex items-center gap-2">

          <span

            className="inline-block h-2 w-2 animate-pulse rounded-full"

            style={{ backgroundColor: ACCENT.ai }}

          />

          <h2

            className="text-[10px] font-semibold uppercase tracking-wider"

            style={{ color: ACCENT_MUTED.ai }}

          >

            AI Conductor

          </h2>

        </div>

        {!embedded && (

          <span className="text-[9px] text-[#666]">

            Interactive fixes · Apply or Compare

          </span>

        )}

      </div>



      {issues.length === 0 ? (

        <p className="text-[10px] text-[#666]">

          ✓ No issues detected — keep composing.

        </p>

      ) : (

        <div className="flex gap-4 overflow-x-auto pb-1">

          {issues.map((issue) => (

            <ConductorIssueCard

              key={issue.id}

              issue={issue}

              onApply={handleApply}

              onCompare={handleCompare}

              onDismiss={(id) =>
                setSession((current) => ({
                  fp: fingerprint,
                  dismissed: (current.fp === fingerprint ? current.dismissed : []).includes(
                    id
                  )
                    ? current.fp === fingerprint
                      ? current.dismissed
                      : []
                    : [...(current.fp === fingerprint ? current.dismissed : []), id],
                  compare: current.fp === fingerprint ? current.compare : null,
                }))
              }

            />

          ))}

        </div>

      )}



      {compare && (

        <AiConductorCompareModal

          compare={compare}

          onClose={() =>
            setSession({
              fp: fingerprint,
              dismissed: session.fp === fingerprint ? session.dismissed : [],
              compare: null,
            })
          }

        />

      )}

    </section>

  );

}


