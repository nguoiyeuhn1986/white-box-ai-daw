"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Renderer,
  Stave,
  StaveConnector,
  type StaveNote,
} from "vexflow";
import {
  deriveChordSymbol,
  measureIndexFromX,
  measureStaveWidthForTickables,
  measureXContent,
  beatFromMeasureX,
  notesInMeasure,
  parseTimeSignature,
  SCORE_PADDING_LEFT,
  staffHitFromPartLayout,
  staffYFromPitch,
  stemGoesUp,
  STAVE_WIDTH,
  STAVE_MARGIN_PX,
  xFromBeatInMeasure,
  type StaffHit,
} from "@/lib/notationUtils";
import {
  pinNoteClefForPartLayout,
  resolveLegacyPartStaffLayout,
  resolveStaffClefForPartNote,
  type PartNoteRoutingContext,
} from "@/lib/notation/legacyPartStaffLayout";
import {
  enrichStaffHitWithNote,
  findPartNoteAtStaffHit,
} from "@/lib/notation/partStaffHitTesting";
import { defaultScoreInputCaretForPart } from "@/lib/notation/partCaretContext";
import { caretFromStaffHit } from "@/lib/scoreEditMode";
import { vexKeyFromStore } from "@/lib/keyOptions";
import {
  dynamicsForMeasureStaff,
  drawDynamicsOnStave,
  resolveDynamicSide,
} from "@/lib/notation/expressive/dynamicRender";
import {
  hairpinFragmentsForMeasureStaff,
  drawHairpinFragmentsOnStave,
} from "@/lib/notation/expressive/hairpinRender";
import {
  expressionTextsForMeasureStaff,
  drawExpressionTextsOnStave,
} from "@/lib/notation/expressive/expressionTextRender";
import {
  pedalFragmentsForMeasureStaff,
  drawPedalFragmentsOnStave,
} from "@/lib/notation/performance/pedalRender";
import {
  ottavaFragmentsForMeasureStaff,
  drawOttavaFragmentsOnStave,
} from "@/lib/notation/performance/ottavaRender";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  findEventsStartingAtMeasure,
  formatTimeSignatureParts,
  getEffectiveKeyAt,
  getEffectiveTimeSignatureAt,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  buildDefaultVoicesForPartLayout,
  createEmptyVoiceHitboxRegistry,
  clearVoiceHitboxes,
  emptyVoiceRoutingState,
  formatAndDrawPreparedMeasureVoices,
  drawPreparedTies,
  drawPreparedSlurs,
  drawPreparedGlissandos,
  measureWidthsFromVoicePlan,
  preparePartMeasureVoices,
  rebuildVoiceHitboxesForPart,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  clearRelationHitboxes,
  createEmptyRelationHitboxRegistry,
  findNoteheadAtPoint,
  findRelationAtPoint,
  rebuildRelationHitboxesAfterPaint,
  toSelectedNotationRelation,
} from "@/lib/notation/relations";
import {
  clearExpressiveMarkHitboxes,
  createEmptyExpressiveMarkHitboxRegistry,
  findExpressiveMarkAtPoint,
  resolvePartPointerHit,
  toSelectedExpressiveMark,
} from "@/lib/notation/expressive/expressiveMarkHitboxes";
import {
  rebuildExpressiveMarkHitboxesAfterPaint,
  type MeasureStaffPaintGeometry,
} from "@/lib/notation/expressive/rebuildExpressiveMarkHitboxes";
import {
  clearPerformanceMarkHitboxes,
  createEmptyPerformanceMarkHitboxRegistry,
  findPerformanceMarkAtPoint,
  toSelectedPerformanceMark,
} from "@/lib/notation/performance/performanceMarkHitboxes";
import { rebuildPerformanceMarkHitboxesAfterPaint } from "@/lib/notation/performance/rebuildPerformanceMarkHitboxes";
import { asStaffId } from "@/types/orchestralScore";
import { useMusicStore } from "@/store/useMusicStore";
import { TrackControlLane } from "./TrackControlLane";
import { ScoreHarmonyLane } from "./ScoreHarmonyLane";
import { useScoreSubPanelVisible } from "@/hooks/useWorkspaceMenuPanel";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { ScoreInputCaretOverlay } from "./ScoreInputCaret";

const STAFF_LABEL_WIDTH = 68;

const PADDING_LEFT = SCORE_PADDING_LEFT;

function StaffLabelMargin({
  label,
  contentHeight,
  staffY,
}: {
  label: string;
  contentHeight: number;
  staffY: number;
}) {
  return (
    <div
      className="relative shrink-0 border-r border-[#e0dbd2] bg-[#faf6ef]"
      style={{ width: STAFF_LABEL_WIDTH, height: contentHeight }}
      aria-hidden
    >
      <span
        className="absolute right-2 text-[11px] font-semibold italic text-[#444]"
        style={{ top: staffY + 28, transform: "translateY(-50%)" }}
      >
        {label}
      </span>
    </div>
  );
}

function RestCursorGhost({ hit }: { hit: StaffHit }) {
  return (
    <g pointerEvents="none">
      <rect
        x={hit.x - 5}
        y={hit.snapY - 12}
        width={10}
        height={24}
        rx={1}
        fill="#64748b"
        fillOpacity={0.55}
        stroke="#475569"
        strokeWidth={1.5}
      />
    </g>
  );
}

function NoteCursorGhost({ hit }: { hit: StaffHit }) {
  const stemUp = stemGoesUp(hit.snapY, hit.clef);
  const stemLen = 28;
  const headRx = 7;
  const headRy = 5;
  const stemX = hit.x + headRx - 1;
  const stemY1 = stemUp ? hit.snapY - headRy : hit.snapY + headRy;
  const stemY2 = stemUp ? stemY1 - stemLen : stemY1 + stemLen;

  return (
    <g pointerEvents="none">
      <ellipse
        cx={hit.x}
        cy={hit.snapY}
        rx={headRx}
        ry={headRy}
        fill="#555"
        fillOpacity={0.55}
        stroke="#333"
        strokeWidth={1.5}
      />
      <line
        x1={stemX}
        y1={stemY1}
        x2={stemX}
        y2={stemY2}
        stroke="#333"
        strokeWidth={1.5}
        strokeLinecap="round"
      />
    </g>
  );
}

export function NotationScore({ focusScore = false }: { focusScore?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [staffHoverState, setStaffHoverState] = useState<{
    layoutKey: string;
    hit: StaffHit;
  } | null>(null);
  const notationZoom = useMusicStore((s) => s.notationZoom);

  const tracks = useMusicStore((s) => s.tracks);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const notationTool = useMusicStore((s) => s.notationTool);
  const scoreEditMode = useMusicStore((s) => s.scoreEditMode);
  const inputCaret = useMusicStore((s) => s.inputCaret);
  const setInputCaret = useMusicStore((s) => s.setInputCaret);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const measureChords = useMusicStore((s) => s.measureChords);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const editorFocusNonce = useMusicStore((s) => s.editorFocusNonce);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const orchestralDocument = useMusicStore((s) => s.orchestralDocument);
  const setActiveInstrument = useMusicStore((s) => s.setActiveInstrument);
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const notationDuration = useMusicStore((s) => s.notationDuration);
  const notationDotted = useMusicStore((s) => s.notationDotted);

  const setActiveMeasure = useMusicStore((s) => s.setActiveMeasure);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);
  const setMeasureChord = useMusicStore((s) => s.setMeasureChord);
  const addNotationAt = useMusicStore((s) => s.addNotationAt);
  const deleteNote = useMusicStore((s) => s.deleteNote);
  const pushHistory = useMusicStore((s) => s.pushHistory);
  const setSelectedNoteIds = useMusicStore((s) => s.setSelectedNoteIds);
  const setSelectedNotationRelation = useMusicStore(
    (s) => s.setSelectedNotationRelation
  );
  const clearSelectedNotationRelation = useMusicStore(
    (s) => s.clearSelectedNotationRelation
  );
  const setSelectedExpressiveMark = useMusicStore(
    (s) => s.setSelectedExpressiveMark
  );
  const clearSelectedExpressiveMark = useMusicStore(
    (s) => s.clearSelectedExpressiveMark
  );
  const setSelectedPerformanceMark = useMusicStore(
    (s) => s.setSelectedPerformanceMark
  );
  const clearSelectedPerformanceMark = useMusicStore(
    (s) => s.clearSelectedPerformanceMark
  );
  const repitchNote = useMusicStore((s) => s.repitchNote);

  const familyInstruments = useMemo(
    () =>
      resolveProjectPartInstruments({
        activeTrack,
        activeInstrument,
        orchestralDocument,
        partMode: false,
      }),
    [activeTrack, activeInstrument, orchestralDocument]
  );
  const { layoutMode } = useScoreEditorView();

  const visibleInstruments = useMemo(
    () =>
      layoutMode === "part"
        ? resolveProjectPartInstruments({
            activeTrack,
            activeInstrument,
            orchestralDocument,
            partMode: true,
          })
        : familyInstruments,
    [
      layoutMode,
      activeTrack,
      activeInstrument,
      orchestralDocument,
      familyInstruments,
    ]
  );

  const notes = tracks[activeTrack];
  const { measureBeats } = parseTimeSignature(timeSignature);
  const partStaffLayout = useMemo(
    () =>
      resolveLegacyPartStaffLayout({
        activeInstrument,
        orchestralDocument,
      }),
    [activeInstrument, orchestralDocument]
  );
  const partRoutingContext = useMemo((): PartNoteRoutingContext | null => {
    if (!orchestralDocument) return null;
    return {
      document: orchestralDocument,
      routing: orchestralDocument.noteRouting,
      crossStaffPlacements: orchestralDocument.crossStaffPlacements ?? null,
    };
  }, [orchestralDocument]);
  const scoreContentHeight = partStaffLayout.contentHeight;
  const scoreDisplayHeight = Math.round(scoreContentHeight * notationZoom);
  const labelStaffY =
    partStaffLayout.staves.reduce((sum, staff) => sum + staff.y, 0) /
    Math.max(partStaffLayout.staves.length, 1);
  const partNotes = useMemo(
    () => notes.filter((note) => note.instrument === activeInstrument),
    [notes, activeInstrument]
  );
  const voiceCatalog = useMemo(() => {
    const fromDocument = resolvePartVoiceCatalog({
      instrumentId: activeInstrument,
      orchestralDocument,
    });
    if (fromDocument) return fromDocument;
    return buildDefaultVoicesForPartLayout({
      instrumentId: activeInstrument,
      staves: partStaffLayout.staves.map((slot, index) => ({
        staffId: asStaffId(`legacy-staff-${activeInstrument}-${index}`),
        role:
          partStaffLayout.isPaired && index === 0
            ? "upper"
            : partStaffLayout.isPaired
              ? "lower"
              : "main",
      })),
    });
  }, [activeInstrument, orchestralDocument, partStaffLayout]);
  const voiceRouting = useMemo(
    () => orchestralDocument?.voiceRouting ?? emptyVoiceRoutingState(),
    [orchestralDocument]
  );
  const noteRouting = useMemo(
    () => orchestralDocument?.noteRouting ?? emptyNoteRoutingState(),
    [orchestralDocument]
  );
  const crossStaffPlacements = useMemo(
    () => orchestralDocument?.crossStaffPlacements ?? null,
    [orchestralDocument]
  );
  const crossStaffBeams = useMemo(
    () => orchestralDocument?.crossStaffBeams ?? null,
    [orchestralDocument]
  );
  const ties = useMemo(
    () => orchestralDocument?.ties ?? null,
    [orchestralDocument]
  );
  const slurs = useMemo(
    () => orchestralDocument?.slurs ?? null,
    [orchestralDocument]
  );
  const tuplets = useMemo(
    () => orchestralDocument?.tuplets ?? null,
    [orchestralDocument]
  );
  const beamOverrides = useMemo(
    () => orchestralDocument?.beamOverrides ?? null,
    [orchestralDocument]
  );
  const expressiveMarks = useMemo(
    () => orchestralDocument?.expressiveMarks ?? null,
    [orchestralDocument]
  );
  const performanceMarks = useMemo(
    () => orchestralDocument?.performanceMarks ?? null,
    [orchestralDocument]
  );
  const voiceRenderPlan = useMemo(
    () =>
      preparePartMeasureVoices({
        notes: partNotes,
        instrumentId: activeInstrument,
        measureBeats,
        partStaffLayout,
        noteRouting,
        voiceRouting,
        voiceDefinitions: voiceCatalog.voices,
        crossStaffPlacements,
        crossStaffBeams,
        ties,
        slurs,
        tuplets,
        beamOverrides,
        expressiveMarks,
        performanceMarks,
        document: orchestralDocument,
      }),
    [
      partNotes,
      activeInstrument,
      measureBeats,
      partStaffLayout,
      noteRouting,
      voiceRouting,
      voiceCatalog,
      crossStaffPlacements,
      crossStaffBeams,
      ties,
      slurs,
      tuplets,
      beamOverrides,
      expressiveMarks,
      performanceMarks,
      orchestralDocument,
    ]
  );
  const voiceHitboxesRef = useRef(createEmptyVoiceHitboxRegistry());
  const relationHitboxesRef = useRef(createEmptyRelationHitboxRegistry());
  const expressiveMarkHitboxesRef = useRef(
    createEmptyExpressiveMarkHitboxRegistry()
  );
  const performanceMarkHitboxesRef = useRef(
    createEmptyPerformanceMarkHitboxRegistry()
  );
  const showHarmonyLane = useScoreSubPanelVisible("harmonyLane");
  const showTrackControlLane = useScoreSubPanelVisible("trackControlLane");
  const measureCount = voiceRenderPlan.measureCount;
  const measureWidths = useMemo(
    () =>
      measureWidthsFromVoicePlan(
        voiceRenderPlan.tickableCountsByMeasure,
        measureStaveWidthForTickables
      ),
    [voiceRenderPlan]
  );
  const tickableCountsKey = voiceRenderPlan.tickableCountsByMeasure.join(",");
  const partStaffSnapshotKey = useMemo(() => {
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument,
      orchestralDocument,
    });
    return layout.staves
      .map((staff) => `${staff.staffIndex}:${staff.y}`)
      .join(";");
  }, [activeInstrument, orchestralDocument]);
  const layoutHoverKey = useMemo(
    () =>
      [
        activeInstrument,
        scoreContentHeight,
        partStaffLayout.isPaired ? "1" : "0",
        tickableCountsKey,
        partStaffSnapshotKey,
      ].join("|"),
    [
      activeInstrument,
      scoreContentHeight,
      partStaffLayout.isPaired,
      tickableCountsKey,
      partStaffSnapshotKey,
    ]
  );
  const staffHover =
    staffHoverState?.layoutKey === layoutHoverKey ? staffHoverState.hit : null;
  const setStaffHover = useCallback(
    (hit: StaffHit | null) => {
      setStaffHoverState(hit ? { layoutKey: layoutHoverKey, hit } : null);
    },
    [layoutHoverKey]
  );
  const effectiveStaffHover =
    scoreEditMode === "noteInput" || scoreEditMode === "select" ? staffHover : null;
  const totalWidth =
    PADDING_LEFT + measureWidths.reduce((sum, w) => sum + w, 0) + 40;
  const displayCaret = {
    ...inputCaret,
    clef: pinNoteClefForPartLayout(inputCaret.clef, partStaffLayout),
  };

  const scoreEventOverlays = useMemo(() => {
    const tempoMarks = scoreEvents.tempoEvents
      .filter((event) => Math.abs(event.position.beat) < 1e-6)
      .map((event) => {
        const measure = measureIndexFromId(event.position.measureId);
        return {
          kind: "tempo" as const,
          measure,
          x: measureXContent(measure, measureWidths, PADDING_LEFT) + 8,
          label: event.text ? `${event.text} (${event.bpm})` : `${event.bpm}`,
        };
      });
    const rehearsalMarks = scoreEvents.rehearsalMarkEvents.map((event) => {
      const measure = measureIndexFromId(event.position.measureId);
      return {
        kind: "rehearsal" as const,
        measure,
        x: measureXContent(measure, measureWidths, PADDING_LEFT) + 12,
        label: event.label,
      };
    });
    return [...tempoMarks, ...rehearsalMarks];
  }, [scoreEvents, measureWidths]);

  useEffect(() => {
    if (activeMeasure == null || !scrollContainerRef.current) return;
    const x = measureXContent(activeMeasure, measureWidths, PADDING_LEFT) - 24;
    scrollContainerRef.current.scrollTo({
      left: Math.max(0, x * notationZoom),
      behavior: "smooth",
    });
  }, [editorFocusNonce, activeMeasure, measureWidths, notationZoom]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setStaffHover(null);
      clearVoiceHitboxes(voiceHitboxesRef.current);
      clearRelationHitboxes(relationHitboxesRef.current);
      clearExpressiveMarkHitboxes(expressiveMarkHitboxesRef.current);
      clearPerformanceMarkHitboxes(performanceMarkHitboxesRef.current);
      clearSelectedNotationRelation();
      clearSelectedExpressiveMark();
      clearSelectedPerformanceMark();
      // Part switch only — do not reset caret on every routing mutation.
      setInputCaret(
        defaultScoreInputCaretForPart(
          activeInstrument,
          partStaffLayout,
          orchestralDocument
        )
      );
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Voice/staff stickiness: reset only on part change
  }, [activeInstrument, setInputCaret, clearSelectedNotationRelation, clearSelectedExpressiveMark, clearSelectedPerformanceMark]);

  // Zoom / layout changes invalidate painted relation / mark geometry on next paint.
  useEffect(() => {
    clearRelationHitboxes(relationHitboxesRef.current);
    clearExpressiveMarkHitboxes(expressiveMarkHitboxesRef.current);
    clearPerformanceMarkHitboxes(performanceMarkHitboxesRef.current);
  }, [notationZoom, partStaffLayout, measureWidths, scoreContentHeight]);

  const renderScore = useCallback(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = "";
    containerRef.current.dataset.instrument = activeInstrument;

    rebuildVoiceHitboxesForPart({
      registry: voiceHitboxesRef.current,
      instrumentId: activeInstrument,
      voices: voiceRenderPlan.voices,
    });

    const height = scoreContentHeight;
    const renderer = new Renderer(containerRef.current, Renderer.Backends.SVG);
    renderer.resize(totalWidth, height);
    const ctx = renderer.getContext();
    ctx.setFillStyle("#1a1a1a");
    ctx.setStrokeStyle("#1a1a1a");
    const sessionNoteMap = new Map<string, StaveNote>();
    const measureGeometries: MeasureStaffPaintGeometry[] = [];

    for (let m = 0; m < measureCount; m++) {
      const x = measureXContent(m, measureWidths, PADDING_LEFT);
      const staveWidth = measureWidths[m] ?? STAVE_WIDTH;
      const effectiveKey = getEffectiveKeyAt(scoreEvents, m, 0, globalSettings.key);
      const effectiveMeter = getEffectiveTimeSignatureAt(scoreEvents, m, 0, timeSignature);
      const measureMeter = formatTimeSignatureParts(
        effectiveMeter.numerator,
        effectiveMeter.denominator
      );
      const keyChanges = findEventsStartingAtMeasure(scoreEvents.keySignatureEvents, m);
      const meterChanges = findEventsStartingAtMeasure(scoreEvents.timeSignatureEvents, m);
      const clefChanges = findEventsStartingAtMeasure(scoreEvents.clefEvents, m);

      const staves = partStaffLayout.staves.map((slot) => {
        const stave = new Stave(x, slot.y, staveWidth);
        if (m === 0) {
          stave.addClef(slot.clef);
        } else {
          const clefChange = clefChanges.find((event) => {
            if (!partStaffLayout.isPaired) return true;
            return slot.role === "lower" ? event.clef === "bass" : event.clef !== "bass";
          });
          if (clefChange) stave.addClef(clefChange.clef);
        }
        if (m === 0 || keyChanges.length > 0) {
          stave.addKeySignature(vexKeyFromStore(effectiveKey.key));
        }
        if (m === 0 || meterChanges.length > 0) {
          stave.addTimeSignature(measureMeter);
        }
        stave.setContext(ctx).draw();
        return stave;
      });

      if (partStaffLayout.showBrace && staves.length === 2 && m === 0) {
        const brace = new StaveConnector(staves[0]!, staves[1]!);
        brace.setType(StaveConnector.type.BRACE);
        brace.setContext(ctx).draw();
      }

      if (partStaffLayout.showBrace && staves.length === 2) {
        const bar = new StaveConnector(staves[0]!, staves[1]!);
        bar.setType(StaveConnector.type.SINGLE);
        bar.setContext(ctx).draw();
      }

      const measureVoices = voiceRenderPlan.voices.filter(
        (voice) => voice.measureIndex === m
      );
      const measureBeams = voiceRenderPlan.crossStaffBeams.filter(
        (beam) => beam.measureIndex === m
      );
      const measureTuplets = voiceRenderPlan.tuplets.filter(
        (tuplet) => tuplet.measureIndex === m
      );
      const measureBeamOverrides = voiceRenderPlan.beamOverrides.filter(
        (override) => override.measureIndex === m
      );
      const { formatError, beamDiagnostics, tupletDiagnostics, noteIdToStaveNote } =
        formatAndDrawPreparedMeasureVoices({
          voices: measureVoices,
          staves,
          clefs: partStaffLayout.staves.map((slot) => slot.clef),
          measureMeter,
          measureBeats,
          formatWidth: staveWidth - STAVE_MARGIN_PX,
          ctx,
          crossStaffBeams: measureBeams,
          beamOverrides: measureBeamOverrides,
          tuplets: measureTuplets,
          articulations: voiceRenderPlan.articulations,
          singleTremolos: voiceRenderPlan.singleTremolos,
          betweenTremolos: voiceRenderPlan.betweenTremolos,
          arpeggios: voiceRenderPlan.arpeggios,
          noteIdToStaveNote: sessionNoteMap,
        });
      if (formatError && typeof console !== "undefined") {
        console.warn("[notation]", formatError.code, formatError.message);
      }
      for (const diagnostic of beamDiagnostics) {
        if (typeof console !== "undefined") {
          console.warn("[notation]", diagnostic.code, diagnostic.message);
        }
      }
      for (const diagnostic of tupletDiagnostics) {
        if (typeof console !== "undefined") {
          console.warn("[notation]", diagnostic.code, diagnostic.message);
        }
      }

      for (let staffSlot = 0; staffSlot < staves.length; staffSlot++) {
        const stave = staves[staffSlot]!;
        const layoutSlot = partStaffLayout.staves[staffSlot];
        if (!layoutSlot) continue;
        const staffId =
          orchestralDocument &&
          findStaffForLegacyInstrument(
            orchestralDocument,
            activeInstrument,
            layoutSlot.staffIndex
          );
        if (!staffId) continue;
        measureGeometries.push({
          measureIndex: m,
          staffId: String(staffId),
          noteStartX: stave.getNoteStartX(),
          formatWidth: staveWidth - STAVE_MARGIN_PX,
          measureBeats,
          aboveY: stave.getYForLine(-1),
          belowY: stave.getYForLine(10),
        });
        const measureDynamics = dynamicsForMeasureStaff(
          voiceRenderPlan.dynamics,
          m,
          String(staffId)
        );
        const dynamicBeatsBySide: Partial<
          Record<"above" | "below", Set<string>>
        > = { above: new Set(), below: new Set() };
        for (const mark of measureDynamics) {
          const side = resolveDynamicSide(mark.placement);
          dynamicBeatsBySide[side]!.add(mark.beatInMeasure.toFixed(6));
        }
        if (measureDynamics.length > 0) {
          const dynamicDiagnostics = drawDynamicsOnStave({
            dynamics: measureDynamics,
            stave,
            ctx,
            measureBeats,
            formatWidth: staveWidth - STAVE_MARGIN_PX,
          });
          for (const diagnostic of dynamicDiagnostics) {
            if (typeof console !== "undefined") {
              console.warn("[notation]", diagnostic.code, diagnostic.message);
            }
          }
        }
        const measureHairpins = hairpinFragmentsForMeasureStaff(
          voiceRenderPlan.hairpins,
          m,
          String(staffId),
          measureBeats
        );
        if (measureHairpins.length > 0) {
          const hairpinDiagnostics = drawHairpinFragmentsOnStave({
            fragments: measureHairpins,
            stave,
            ctx,
            measureBeats,
            formatWidth: staveWidth - STAVE_MARGIN_PX,
            dynamicBeatsBySide,
          });
          for (const diagnostic of hairpinDiagnostics) {
            if (typeof console !== "undefined") {
              console.warn("[notation]", diagnostic.code, diagnostic.message);
            }
          }
        }
        const measureTexts = expressionTextsForMeasureStaff(
          voiceRenderPlan.expressionTexts,
          m,
          String(staffId)
        );
        if (measureTexts.length > 0) {
          const occupiedBeatsBySide: Partial<
            Record<"above" | "below", Set<string>>
          > = {
            above: new Set(dynamicBeatsBySide.above),
            below: new Set(dynamicBeatsBySide.below),
          };
          for (const fragment of measureHairpins) {
            const side =
              fragment.placement === "above" ? "above" : "below";
            occupiedBeatsBySide[side]!.add(
              fragment.startBeatInMeasure.toFixed(6)
            );
          }
          const textDiagnostics = drawExpressionTextsOnStave({
            texts: measureTexts,
            stave,
            ctx,
            measureBeats,
            formatWidth: staveWidth - STAVE_MARGIN_PX,
            occupiedBeatsBySide,
          });
          for (const diagnostic of textDiagnostics) {
            if (typeof console !== "undefined") {
              console.warn("[notation]", diagnostic.code, diagnostic.message);
            }
          }
        }
        const measurePedals = pedalFragmentsForMeasureStaff(
          voiceRenderPlan.pedals,
          m,
          String(staffId),
          measureBeats
        );
        if (measurePedals.length > 0) {
          const pedalDiagnostics = drawPedalFragmentsOnStave({
            fragments: measurePedals,
            stave,
            ctx,
            measureBeats,
            formatWidth: staveWidth - STAVE_MARGIN_PX,
          });
          for (const diagnostic of pedalDiagnostics) {
            if (typeof console !== "undefined") {
              console.warn("[notation]", diagnostic.code, diagnostic.message);
            }
          }
        }
        const measureOttavas = ottavaFragmentsForMeasureStaff(
          voiceRenderPlan.ottavas,
          m,
          String(staffId),
          measureBeats
        );
        if (measureOttavas.length > 0) {
          const ottavaDiagnostics = drawOttavaFragmentsOnStave({
            fragments: measureOttavas,
            stave,
            ctx,
            measureBeats,
            formatWidth: staveWidth - STAVE_MARGIN_PX,
          });
          for (const diagnostic of ottavaDiagnostics) {
            if (typeof console !== "undefined") {
              console.warn("[notation]", diagnostic.code, diagnostic.message);
            }
          }
        }
      }
      void noteIdToStaveNote;
    }

    const tieDiagnostics = drawPreparedTies({
      ties: voiceRenderPlan.ties,
      noteIdToStaveNote: sessionNoteMap,
      ctx,
    });
    for (const diagnostic of tieDiagnostics) {
      if (typeof console !== "undefined") {
        console.warn("[notation]", diagnostic.code, diagnostic.message);
      }
    }

    const slurDiagnostics = drawPreparedSlurs({
      slurs: voiceRenderPlan.slurs,
      noteIdToStaveNote: sessionNoteMap,
      ctx,
    });
    for (const diagnostic of slurDiagnostics) {
      if (typeof console !== "undefined") {
        console.warn("[notation]", diagnostic.code, diagnostic.message);
      }
    }

    const glissandoDiagnostics = drawPreparedGlissandos({
      glissandos: voiceRenderPlan.glissandos,
      noteIdToStaveNote: sessionNoteMap,
      ctx,
    });
    for (const diagnostic of glissandoDiagnostics) {
      if (typeof console !== "undefined") {
        console.warn("[notation]", diagnostic.code, diagnostic.message);
      }
    }

    if (layoutMode === "part") {
      rebuildRelationHitboxesAfterPaint({
        registry: relationHitboxesRef.current,
        instrumentId: activeInstrument,
        noteIdToStaveNote: sessionNoteMap,
        ties: voiceRenderPlan.ties,
        slurs: voiceRenderPlan.slurs,
        tuplets: voiceRenderPlan.tuplets,
        beamOverrides: voiceRenderPlan.beamOverrides,
      });
      rebuildExpressiveMarkHitboxesAfterPaint({
        registry: expressiveMarkHitboxesRef.current,
        instrumentId: activeInstrument,
        noteIdToStaveNote: sessionNoteMap,
        articulations: voiceRenderPlan.articulations,
        dynamics: voiceRenderPlan.dynamics,
        hairpins: voiceRenderPlan.hairpins,
        expressionTexts: voiceRenderPlan.expressionTexts,
        measureGeometries,
      });
      rebuildPerformanceMarkHitboxesAfterPaint({
        registry: performanceMarkHitboxesRef.current,
        instrumentId: activeInstrument,
        noteIdToStaveNote: sessionNoteMap,
        pedals: voiceRenderPlan.pedals,
        ottavas: voiceRenderPlan.ottavas,
        singleTremolos: voiceRenderPlan.singleTremolos,
        betweenTremolos: voiceRenderPlan.betweenTremolos,
        arpeggios: voiceRenderPlan.arpeggios,
        glissandos: voiceRenderPlan.glissandos,
        measureGeometries,
      });
    } else {
      clearRelationHitboxes(relationHitboxesRef.current);
      clearExpressiveMarkHitboxes(expressiveMarkHitboxesRef.current);
      clearPerformanceMarkHitboxes(performanceMarkHitboxesRef.current);
    }
  }, [
    voiceRenderPlan,
    partStaffLayout,
    scoreContentHeight,
    measureCount,
    measureWidths,
    totalWidth,
    timeSignature,
    measureBeats,
    globalSettings.key,
    scoreEvents,
    activeInstrument,
    layoutMode,
  ]);

  useEffect(() => {
    renderScore();
  }, [renderScore]);

  const hitOptions = useMemo(
    () => ({
      instrumentId: activeInstrument,
      document: orchestralDocument,
    }),
    [activeInstrument, orchestralDocument]
  );

  const toggleSelectNote = (noteId: string, additive: boolean) => {
    if (additive) {
      const next = selectedNoteIds.includes(noteId)
        ? selectedNoteIds.filter((id) => id !== noteId)
        : [...selectedNoteIds, noteId];
      setSelectedNoteIds(next);
    } else {
      setSelectedNoteIds(
        selectedNoteIds.includes(noteId) && selectedNoteIds.length === 1 ? [] : [noteId]
      );
    }
  };

  const trySelectRelationOrNotehead = (
    x: number,
    y: number,
    additive: boolean
  ): "notehead" | "expressiveMark" | "performanceMark" | "relation" | "none" => {
    if (layoutMode !== "part") return "none";
    const notehead = findNoteheadAtPoint(relationHitboxesRef.current, x, y);
    const expressive = findExpressiveMarkAtPoint(
      expressiveMarkHitboxesRef.current,
      x,
      y
    );
    const performance = findPerformanceMarkAtPoint(
      performanceMarkHitboxesRef.current,
      x,
      y
    );
    const relation = findRelationAtPoint(relationHitboxesRef.current, x, y);
    const pointer = resolvePartPointerHit({
      notehead: notehead ? { noteId: notehead.noteId } : null,
      expressive,
      performance,
      relation,
    });
    if (pointer.kind === "notehead") {
      toggleSelectNote(pointer.noteId, additive);
      return "notehead";
    }
    if (pointer.kind === "expressiveMark") {
      setSelectedExpressiveMark(toSelectedExpressiveMark(pointer.hit));
      return "expressiveMark";
    }
    if (pointer.kind === "performanceMark") {
      setSelectedPerformanceMark(toSelectedPerformanceMark(pointer.hit));
      return "performanceMark";
    }
    if (pointer.kind === "relation") {
      setSelectedNotationRelation(toSelectedNotationRelation(pointer.hit));
      return "relation";
    }
    return "none";
  };

  const findPartNoteAtHit = (hit: StaffHit) =>
    findPartNoteAtStaffHit(
      partNotes,
      hit,
      measureBeats,
      partStaffLayout,
      partRoutingContext
    );

  const resolveStaffHit = (x: number, y: number): StaffHit | null => {
    const hit = staffHitFromPartLayout(
      x,
      y,
      measureCount,
      measureBeats,
      partStaffLayout,
      PADDING_LEFT,
      measureWidths,
      hitOptions
    );
    if (!hit) return null;
    const note = findPartNoteAtHit(hit);
    return enrichStaffHitWithNote(hit, note);
  };

  const overlayCoords = (e: React.MouseEvent) => {
    if (!overlayRef.current) return null;
    const rect = overlayRef.current.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / notationZoom,
      y: (e.clientY - rect.top) / notationZoom,
    };
  };

  const handleOverlayClick = (e: React.MouseEvent) => {
    const coords = overlayCoords(e);
    if (!coords) return;

    const hit = resolveStaffHit(coords.x, coords.y);
    const measure = hit
      ? hit.measure
      : Math.max(
          0,
          Math.min(
            measureCount - 1,
            measureIndexFromX(coords.x, measureCount, measureWidths, PADDING_LEFT)
          )
        );

    if (scoreEditMode === "noteInput" && notationTool === "pen") {
      if (hit) {
        setActiveMeasure(hit.measure);
        setInputCaret(caretFromStaffHit(hit, inputCaret.voice));
        addNotationAt(
          hit.measure,
          hit.pitch,
          false,
          hit.clef,
          hit.beatInMeasure,
          hit.staffId
        );
      } else {
        const beatInMeasure = beatFromMeasureX(
          coords.x,
          measure,
          measureBeats,
          PADDING_LEFT,
          measureWidths
        );
        setActiveMeasure(measure);
        setInputCaret({
          ...inputCaret,
          measure,
          beatInMeasure,
        });
      }
      return;
    }

    if (scoreEditMode === "noteInput" && notationTool === "rest") {
      if (!hit) return;
      setActiveMeasure(hit.measure);
      setInputCaret(caretFromStaffHit(hit, inputCaret.voice));
      addNotationAt(
        hit.measure,
        hit.pitch,
        true,
        hit.clef,
        hit.beatInMeasure,
        hit.staffId
      );
      return;
    }

    if (scoreEditMode === "repitch") {
      setActiveMeasure(measure);
      if (hit) {
        setInputCaret(caretFromStaffHit(hit, inputCaret.voice));
      }
      if (layoutMode === "part") {
        const visual = trySelectRelationOrNotehead(
          coords.x,
          coords.y,
          e.shiftKey
        );
        if (visual === "relation" || visual === "expressiveMark" || visual === "performanceMark") {
          return;
        }
        if (visual === "notehead") {
          if (selectedNoteIds.length > 0 && hit) {
            for (const noteId of selectedNoteIds) {
              const note = partNotes.find((entry) => entry.id === noteId);
              if (!note || note.velocity === 0) continue;
              const noteStaffIndex =
                partStaffLayout.staves.find(
                  (slot) =>
                    slot.clef ===
                    resolveStaffClefForPartNote(
                      note,
                      partStaffLayout,
                      partRoutingContext
                    )
                )?.staffIndex ?? 0;
              if (hit.staffIndex !== noteStaffIndex) continue;
              repitchNote(activeTrack, noteId, hit.pitch);
            }
            return;
          }
          return;
        }
      }
      if (hit && selectedNoteIds.length > 0) {
        for (const noteId of selectedNoteIds) {
          const note = partNotes.find((entry) => entry.id === noteId);
          if (!note || note.velocity === 0) continue;
          const noteStaffIndex =
            partStaffLayout.staves.find(
              (slot) =>
                slot.clef ===
                resolveStaffClefForPartNote(note, partStaffLayout, partRoutingContext)
            )?.staffIndex ?? 0;
          if (hit.staffIndex !== noteStaffIndex) continue;
          repitchNote(activeTrack, noteId, hit.pitch);
        }
        return;
      }
      if (hit?.noteId) {
        toggleSelectNote(hit.noteId, e.shiftKey);
      } else if (!hit) {
        setSelectedNoteIds([]);
        clearSelectedNotationRelation();
        clearSelectedExpressiveMark();
        clearSelectedPerformanceMark();
      }
      return;
    }

    if (scoreEditMode === "select" || scoreEditMode === "insert" || scoreEditMode === "chordInput") {
      setActiveMeasure(measure);
      if (hit) {
        setInputCaret(caretFromStaffHit(hit, inputCaret.voice));
      }
      const visual = trySelectRelationOrNotehead(coords.x, coords.y, e.shiftKey);
      if (
        visual === "relation" ||
        visual === "expressiveMark" ||
        visual === "performanceMark" ||
        visual === "notehead"
      ) {
        return;
      }
      if (!hit) {
        const inMeasure = notesInMeasure(partNotes, measure, measureBeats);
        setSelectedNoteIds(inMeasure.filter((n) => n.velocity > 0).map((n) => n.id));
        clearSelectedNotationRelation();
        clearSelectedExpressiveMark();
        clearSelectedPerformanceMark();
        return;
      }
      const note = findPartNoteAtHit(hit);
      if (note) {
        toggleSelectNote(note.id, e.shiftKey);
      } else {
        // Empty space on a physical staff — place caret, clear selection.
        setSelectedNoteIds([]);
        clearSelectedNotationRelation();
        clearSelectedExpressiveMark();
        clearSelectedPerformanceMark();
      }
      return;
    }

    if (notationTool === "eraser") {
      setActiveMeasure(measure);
      if (hit) {
        const note = findPartNoteAtHit(hit);
        if (note) {
          pushHistory();
          deleteNote(activeTrack, note.id);
          setSelectedNoteIds(selectedNoteIds.filter((id) => id !== note.id));
          return;
        }
      }
      const inMeasure = notesInMeasure(partNotes, measure, measureBeats);
      if (inMeasure.length > 0) {
        pushHistory();
        deleteNote(activeTrack, inMeasure[inMeasure.length - 1].id);
      }
    }
  };

  const handleMeasureDoubleClick = (measure: number) => {
    const derived = deriveChordSymbol(notesInMeasure(partNotes, measure, measureBeats));
    const current = measureChords[measure] ?? derived ?? "C";
    const next = window.prompt(`Hợp âm ô ${measure + 1}:`, current);
    if (next !== null) setMeasureChord(measure, next.trim() || current);
  };

  const countNotesForInstrument = (instrumentId: string) =>
    notes.filter((n) => n.velocity > 0 && n.instrument === instrumentId).length;

  const staffPanel = (
    <div
      className={`relative flex min-w-0 overflow-auto rounded-lg border border-[#e0dbd2] bg-[#faf6ef] ${
        focusScore ? "min-h-0 flex-1" : "flex-1"
      }`}
      ref={scrollContainerRef}
    >
      <StaffLabelMargin
        label={getOrchestraInstrument(activeInstrument)?.label ?? activeInstrument}
        contentHeight={scoreContentHeight}
        staffY={labelStaffY}
      />
      <div
        className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
        style={{
          maxHeight: focusScore ? undefined : scoreDisplayHeight + 24,
        }}
      >
        <div
          className="relative origin-top-left"
          style={{
            width: totalWidth * notationZoom,
            height: scoreDisplayHeight,
            transform: `scale(${notationZoom})`,
            transformOrigin: "top left",
          }}
        >
          <div
            className="relative"
            style={{ width: totalWidth, height: scoreContentHeight }}
          >
            <div key={activeInstrument} ref={containerRef} />
            {scoreEventOverlays.length > 0 && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-[4]"
                width={totalWidth}
                height={scoreContentHeight}
              >
                {scoreEventOverlays.map((mark) =>
                  mark.kind === "tempo" ? (
                    <text
                      key={`tempo-${mark.measure}-${mark.label}`}
                      x={mark.x}
                      y={(partStaffLayout.staves[0]?.y ?? 90) - 18}
                      fill="#444"
                      fontSize={11}
                      fontStyle="italic"
                      fontFamily="Georgia, serif"
                    >
                      {mark.label}
                    </text>
                  ) : (
                    <g key={`rehearsal-${mark.measure}-${mark.label}`}>
                      <rect
                        x={mark.x - 4}
                        y={(partStaffLayout.staves[0]?.y ?? 90) - 42}
                        width={Math.max(18, mark.label.length * 8 + 8)}
                        height={16}
                        fill="#faf6ef"
                        stroke="#333"
                        strokeWidth={1}
                      />
                      <text
                        x={mark.x}
                        y={(partStaffLayout.staves[0]?.y ?? 90) - 30}
                        fill="#222"
                        fontSize={11}
                        fontWeight="600"
                        fontFamily="Arial, sans-serif"
                      >
                        {mark.label}
                      </text>
                    </g>
                  )
                )}
              </svg>
            )}
            <div
              ref={overlayRef}
              data-score-pointer-layer="hit-target"
              className={`absolute left-0 top-0 z-[8] ${
                scoreEditMode === "noteInput" && effectiveStaffHover
                  ? "cursor-none"
                  : scoreEditMode === "select" || notationTool === "eraser"
                    ? "cursor-pointer"
                    : "cursor-default"
              }`}
              style={{ width: totalWidth, height: scoreContentHeight }}
              onClick={handleOverlayClick}
              onMouseMove={(e) => {
                const coords = overlayCoords(e);
                if (!coords) return;

                if (scoreEditMode === "noteInput") {
                  const hoverHit = resolveStaffHit(coords.x, coords.y);
                  setStaffHover(hoverHit);
                  return;
                }

                if (scoreEditMode === "select" || scoreEditMode === "repitch" || notationTool === "eraser") {
                  const hoverHit = resolveStaffHit(coords.x, coords.y);
                  setStaffHover(hoverHit);
                  return;
                }

                setStaffHover(null);
              }}
              onMouseLeave={() => setStaffHover(null)}
            />
            {(scoreEditMode === "noteInput" || notationTool === "select") && effectiveStaffHover && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-10"
                width={totalWidth}
                height={scoreContentHeight}
              >
                <NoteCursorGhost hit={effectiveStaffHover} />
              </svg>
            )}
            {scoreEditMode === "noteInput" && notationTool === "rest" && effectiveStaffHover && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-10"
                width={totalWidth}
                height={scoreContentHeight}
              >
                <RestCursorGhost hit={effectiveStaffHover} />
              </svg>
            )}
            {(scoreEditMode === "noteInput" || scoreEditMode === "select") && effectiveStaffHover && (
                <div
                  className="pointer-events-none absolute z-20 rounded bg-[#333] px-2 py-0.5 text-[10px] text-white shadow-lg"
                  style={{
                    left: effectiveStaffHover.x + 12,
                    top: effectiveStaffHover.snapY - 36,
                  }}
                >
                  {scoreEditMode === "noteInput" && notationTool === "rest"
                    ? `Rest · m${effectiveStaffHover.measure + 1}`
                    : `${effectiveStaffHover.pitch} · m${effectiveStaffHover.measure + 1}`}
                </div>
              )}
            {scoreEditMode === "noteInput" && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-[6]"
                width={totalWidth}
                height={scoreContentHeight}
              >
                <ScoreInputCaretOverlay
                  caret={displayCaret}
                  duration={notationDuration}
                  dotted={notationDotted}
                  measureBeats={measureBeats}
                  paddingLeft={PADDING_LEFT}
                  measureWidths={measureWidths}
                  contentHeight={scoreContentHeight}
                  staveY={
                    partStaffLayout.staves.find((staff) => staff.clef === displayCaret.clef)?.y ??
                    partStaffLayout.staves[0]?.y
                  }
                />
              </svg>
            )}
            {selectedNoteIds.length > 0 && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-[5]"
                width={totalWidth}
                height={scoreContentHeight}
              >
                {partNotes
                  .filter((n) => selectedNoteIds.includes(n.id) && n.velocity > 0)
                  .map((n) => {
                    const measure = Math.floor(n.time / measureBeats);
                    const clef = resolveStaffClefForPartNote(
                      n,
                      partStaffLayout,
                      partRoutingContext
                    );
                    const staveY =
                      partStaffLayout.staves.find((staff) => staff.clef === clef)?.y ??
                      partStaffLayout.staves[0]?.y;
                    const snapY = staffYFromPitch(n.pitch, clef, staveY);
                    const beatInMeasure = n.time - measure * measureBeats;
                    const x = xFromBeatInMeasure(
                      measure,
                      beatInMeasure,
                      measureBeats,
                      PADDING_LEFT,
                      measureWidths
                    );
                    return (
                      <rect
                        key={n.id}
                        x={x - 10}
                        y={snapY - 14}
                        width={20}
                        height={28}
                        rx={4}
                        fill="#555"
                        fillOpacity={0.15}
                        stroke="#333"
                        strokeWidth={1.5}
                      />
                    );
                  })}
              </svg>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-[#ece8e0]"
      data-renderer="legacy-notation-score"
    >
      {showHarmonyLane && (
        <ScoreHarmonyLane
          measureCount={measureCount}
          measureWidths={measureWidths}
          measureBeats={measureBeats}
          measureChords={measureChords}
          notes={notes}
          homeKey={globalSettings.key}
          activeMeasure={activeMeasure}
          onMeasureClick={jumpToMeasure}
          onMeasureDoubleClick={handleMeasureDoubleClick}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
        {visibleInstruments.map((inst) => {
          const isActive = activeInstrument === inst.id;
          return (
            <div
              key={inst.id}
              className={`flex min-h-0 gap-2 ${
                isActive ? "min-h-0 flex-1" : "shrink-0"
              }`}
            >
              {showTrackControlLane ? (
                <TrackControlLane
                  instrument={inst}
                  active={isActive}
                  onSelect={() => setActiveInstrument(inst.id)}
                />
              ) : (
                <StaffLabelMargin
                  label={inst.label}
                  contentHeight={scoreContentHeight}
                  staffY={labelStaffY}
                />
              )}
              {isActive ? (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">{staffPanel}</div>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveInstrument(inst.id)}
                  className="flex min-h-[72px] flex-1 items-center justify-center rounded-lg border border-dashed border-[#ccc] bg-[#e5e0d8] px-3 text-center text-[10px] text-[#888] hover:border-[#aaa] hover:bg-[#ebe6de]"
                >
                  {inst.label}
                  {countNotesForInstrument(inst.id) > 0 && (
                    <span className="ml-1 text-[9px] text-[#aaa]">
                      · {countNotesForInstrument(inst.id)} notes
                    </span>
                  )}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
