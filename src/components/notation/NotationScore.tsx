"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCachedScoreLayout } from "@/modules/performance";
import {
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  Voice,
} from "vexflow";
import {
  BASS_STAVE_Y,
  buildMeasureStaveNotes,
  deriveChordSymbol,
  specsBeatTotalForMeasure,
  findNoteAtStaffHit,
  getDisplayNotationNotes,
  measureStaveWidthsForScore,
  measureIndexFromX,
  measureXContent,
  beatFromMeasureX,
  noteStaffClef,
  notesInMeasure,
  parseTimeSignature,
  SCORE_PADDING_LEFT,
  specToStaveNote,
  staffHitFromCoordinates,
  staffYFromPitch,
  stemGoesUp,
  STAVE_WIDTH,
  STAVE_MARGIN_PX,
  xFromBeatInMeasure,
  TREBLE_STAVE_Y,
  type StaffHit,
} from "@/lib/notationUtils";
import { vexKeyFromStore } from "@/lib/keyOptions";
import {
  findEventsStartingAtMeasure,
  formatTimeSignatureParts,
  getEffectiveKeyAt,
  getEffectiveTimeSignatureAt,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import { getOrchestraInstrument, ORCHESTRA_BY_FAMILY } from "@/lib/orchestraInstruments";
import { useMusicStore } from "@/store/useMusicStore";
import { TrackControlLane } from "./TrackControlLane";
import { ScoreHarmonyLane } from "./ScoreHarmonyLane";
import { useScoreSubPanelVisible } from "@/hooks/useWorkspaceMenuPanel";
import { useScoreEditorView } from "@/hooks/useScoreEditorView";
import { caretFromStaffHit } from "@/lib/scoreEditMode";
import { ScoreInputCaretOverlay } from "./ScoreInputCaret";

const STAFF_LABEL_WIDTH = 68;

const TREBLE_Y = TREBLE_STAVE_Y;
const BASS_Y = BASS_STAVE_Y;
const PADDING_LEFT = SCORE_PADDING_LEFT;
const SCORE_CONTENT_HEIGHT = BASS_STAVE_Y + 110;

function StaffLabelMargin({ label }: { label: string }) {
  const labelY = (TREBLE_Y + BASS_Y) / 2 + 8;
  return (
    <div
      className="relative shrink-0 border-r border-[#e0dbd2] bg-[#faf6ef]"
      style={{ width: STAFF_LABEL_WIDTH, height: SCORE_CONTENT_HEIGHT }}
      aria-hidden
    >
      <span
        className="absolute right-2 text-[11px] font-semibold italic text-[#444]"
        style={{ top: labelY, transform: "translateY(-50%)" }}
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
  const [staffHover, setStaffHover] = useState<StaffHit | null>(null);
  const notationZoom = useMusicStore((s) => s.notationZoom);
  const scoreDisplayHeight = Math.round(SCORE_CONTENT_HEIGHT * notationZoom);

  const tracks = useMusicStore((s) => s.tracks);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const notationTool = useMusicStore((s) => s.notationTool);
  const scoreEditMode = useMusicStore((s) => s.scoreEditMode);
  const effectiveStaffHover =
    scoreEditMode === "noteInput" || scoreEditMode === "select" ? staffHover : null;
  const inputCaret = useMusicStore((s) => s.inputCaret);
  const setInputCaret = useMusicStore((s) => s.setInputCaret);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const scoreEvents = useMusicStore((s) => s.scoreEvents);
  const measureChords = useMusicStore((s) => s.measureChords);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const editorFocusNonce = useMusicStore((s) => s.editorFocusNonce);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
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

  const familyInstruments = ORCHESTRA_BY_FAMILY[activeTrack];
  const { layoutMode } = useScoreEditorView();

  const visibleInstruments =
    layoutMode === "part"
      ? familyInstruments.filter((inst) => inst.id === activeInstrument)
      : familyInstruments;

  const notes = tracks[activeTrack];
  const { measureBeats } = parseTimeSignature(timeSignature);
  const displayNotes = useMemo(
    () => getDisplayNotationNotes(notes, measureBeats),
    [notes, measureBeats]
  );
  const scoreLayout = useCachedScoreLayout(displayNotes, measureBeats, 8);
  const showHarmonyLane = useScoreSubPanelVisible("harmonyLane");
  const showTrackControlLane = useScoreSubPanelVisible("trackControlLane");
  const measureCount = scoreLayout.measureCount;
  const measureWidths = useMemo(
    () =>
      measureStaveWidthsForScore(
        scoreLayout.treble,
        scoreLayout.bass,
        measureBeats
      ),
    [scoreLayout, measureBeats]
  );
  const totalWidth =
    PADDING_LEFT + measureWidths.reduce((sum, w) => sum + w, 0) + 40;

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

  const renderScore = useCallback(() => {
    if (!containerRef.current) return;
    containerRef.current.innerHTML = "";

    const height = SCORE_CONTENT_HEIGHT;
    const renderer = new Renderer(containerRef.current, Renderer.Backends.SVG);
    renderer.resize(totalWidth, height);
    const ctx = renderer.getContext();
    ctx.setFillStyle("#1a1a1a");
    ctx.setStrokeStyle("#1a1a1a");

    for (let m = 0; m < measureCount; m++) {
      const x = measureXContent(m, measureWidths, PADDING_LEFT);
      const staveWidth = measureWidths[m] ?? STAVE_WIDTH;
      const trebleNotes = scoreLayout.treble[m]?.filter((n) => n.velocity !== 0) ?? [];
      const bassNotes = scoreLayout.bass[m]?.filter((n) => n.velocity !== 0) ?? [];

      const measureStart = m * measureBeats;
      const effectiveKey = getEffectiveKeyAt(scoreEvents, m, 0, globalSettings.key);
      const effectiveMeter = getEffectiveTimeSignatureAt(scoreEvents, m, 0, timeSignature);
      const measureMeter = formatTimeSignatureParts(
        effectiveMeter.numerator,
        effectiveMeter.denominator
      );
      const keyChanges = findEventsStartingAtMeasure(scoreEvents.keySignatureEvents, m);
      const meterChanges = findEventsStartingAtMeasure(scoreEvents.timeSignatureEvents, m);
      const clefChanges = findEventsStartingAtMeasure(scoreEvents.clefEvents, m);

      const treble = new Stave(x, TREBLE_Y, staveWidth);
      if (m === 0) {
        treble.addClef("treble");
      } else {
        const trebleClefChange = clefChanges.find((event) => event.clef !== "bass");
        if (trebleClefChange) treble.addClef(trebleClefChange.clef);
      }
      if (m === 0 || keyChanges.length > 0) {
        treble.addKeySignature(vexKeyFromStore(effectiveKey.key));
      }
      if (m === 0 || meterChanges.length > 0) {
        treble.addTimeSignature(measureMeter);
      }
      treble.setContext(ctx).draw();

      const bass = new Stave(x, BASS_Y, staveWidth);
      if (m === 0) {
        bass.addClef("bass");
      } else {
        const bassClefChange = clefChanges.find((event) => event.clef === "bass");
        if (bassClefChange) bass.addClef("bass");
      }
      if (m === 0 || meterChanges.length > 0) {
        bass.addTimeSignature(measureMeter);
      }
      bass.setContext(ctx).draw();

      if (m === 0) {
        const brace = new StaveConnector(treble, bass);
        brace.setType(StaveConnector.type.BRACE);
        brace.setContext(ctx).draw();
      }

      const bar = new StaveConnector(treble, bass);
      bar.setType(StaveConnector.type.SINGLE);
      bar.setContext(ctx).draw();

      const drawMeasureVoices = () => {
        const trebleSpecs = buildMeasureStaveNotes(trebleNotes, measureStart, measureBeats);
        const bassSpecs = buildMeasureStaveNotes(bassNotes, measureStart, measureBeats);

        const trebleStaveNotes = trebleSpecs.map((s) => specToStaveNote(s, StaveNote, "treble"));
        const bassStaveNotes = bassSpecs.map((s) => specToStaveNote(s, StaveNote, "bass"));

        const voices: { voice: Voice; stave: Stave }[] = [];

        if (trebleStaveNotes.length > 0) {
          const trebleVoice = new Voice(measureMeter);
          const trebleBeats = specsBeatTotalForMeasure(trebleSpecs, measureBeats);
          trebleVoice.setStrict(trebleBeats >= measureBeats - 0.05);
          trebleVoice.addTickables(trebleStaveNotes);
          voices.push({ voice: trebleVoice, stave: treble });
        }

        if (bassStaveNotes.length > 0) {
          const bassVoice = new Voice(measureMeter);
          const bassBeats = specsBeatTotalForMeasure(bassSpecs, measureBeats);
          bassVoice.setStrict(bassBeats >= measureBeats - 0.05);
          bassVoice.addTickables(bassStaveNotes);
          voices.push({ voice: bassVoice, stave: bass });
        }

        if (voices.length === 0) return;

        const formatter = new Formatter();
        formatter.joinVoices(voices.map((v) => v.voice));
        const formatWidth = staveWidth - STAVE_MARGIN_PX;
        formatter.format(
          voices.map((v) => v.voice),
          formatWidth
        );
        for (const { voice, stave } of voices) {
          voice.draw(ctx, stave);
        }
      };

      drawMeasureVoices();
    }
  }, [
    displayNotes,
    scoreLayout,
    measureCount,
    measureWidths,
    totalWidth,
    timeSignature,
    measureBeats,
    globalSettings.key,
    scoreEvents,
    notationZoom,
  ]);

  useEffect(() => {
    renderScore();
  }, [renderScore]);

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

    const hit = staffHitFromCoordinates(
      coords.x,
      coords.y,
      measureCount,
      measureBeats,
      PADDING_LEFT,
      measureWidths
    );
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
        setInputCaret(caretFromStaffHit(hit));
        addNotationAt(hit.measure, hit.pitch, false, hit.clef, hit.beatInMeasure);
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
      setInputCaret(caretFromStaffHit(hit));
      addNotationAt(hit.measure, hit.pitch, true, hit.clef, hit.beatInMeasure);
      return;
    }

    if (scoreEditMode === "select" || scoreEditMode === "insert" || scoreEditMode === "repitch" || scoreEditMode === "chordInput") {
      setActiveMeasure(measure);
      if (!hit) {
        const inMeasure = notesInMeasure(notes, measure, measureBeats);
        setSelectedNoteIds(inMeasure.filter((n) => n.velocity > 0).map((n) => n.id));
        return;
      }
      const note = findNoteAtStaffHit(notes, hit, measureBeats);
      if (note) {
        toggleSelectNote(note.id, e.shiftKey);
      } else {
        setSelectedNoteIds([]);
      }
      return;
    }

    if (notationTool === "eraser") {
      setActiveMeasure(measure);
      if (hit) {
        const note = findNoteAtStaffHit(notes, hit, measureBeats);
        if (note) {
          pushHistory();
          deleteNote(activeTrack, note.id);
          setSelectedNoteIds(selectedNoteIds.filter((id) => id !== note.id));
          return;
        }
      }
      const inMeasure = notesInMeasure(notes, measure, measureBeats);
      if (inMeasure.length > 0) {
        pushHistory();
        deleteNote(activeTrack, inMeasure[inMeasure.length - 1].id);
      }
    }
  };

  const handleMeasureDoubleClick = (measure: number) => {
    const derived = deriveChordSymbol(notesInMeasure(notes, measure, measureBeats));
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
            style={{ width: totalWidth, height: SCORE_CONTENT_HEIGHT }}
          >
            <div ref={containerRef} />
            {scoreEventOverlays.length > 0 && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-[4]"
                width={totalWidth}
                height={SCORE_CONTENT_HEIGHT}
              >
                {scoreEventOverlays.map((mark) =>
                  mark.kind === "tempo" ? (
                    <text
                      key={`tempo-${mark.measure}-${mark.label}`}
                      x={mark.x}
                      y={TREBLE_Y - 18}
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
                        y={TREBLE_Y - 42}
                        width={Math.max(18, mark.label.length * 8 + 8)}
                        height={16}
                        fill="#faf6ef"
                        stroke="#333"
                        strokeWidth={1}
                      />
                      <text
                        x={mark.x}
                        y={TREBLE_Y - 30}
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
              className={`absolute left-0 top-0 ${
                scoreEditMode === "noteInput" && effectiveStaffHover
                  ? "cursor-none"
                  : scoreEditMode === "select" || notationTool === "eraser"
                    ? "cursor-pointer"
                    : "cursor-default"
              }`}
              style={{ width: totalWidth, height: SCORE_CONTENT_HEIGHT }}
              onClick={handleOverlayClick}
              onMouseMove={(e) => {
                const coords = overlayCoords(e);
                if (!coords) return;

                if (scoreEditMode === "noteInput") {
                  const hoverHit = staffHitFromCoordinates(
                    coords.x,
                    coords.y,
                    measureCount,
                    measureBeats,
                    PADDING_LEFT,
                    measureWidths
                  );
                  setStaffHover(hoverHit);
                  return;
                }

                if (scoreEditMode === "select" || notationTool === "eraser") {
                  const hoverHit = staffHitFromCoordinates(
                    coords.x,
                    coords.y,
                    measureCount,
                    measureBeats,
                    PADDING_LEFT,
                    measureWidths
                  );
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
                height={SCORE_CONTENT_HEIGHT}
              >
                <NoteCursorGhost hit={effectiveStaffHover} />
              </svg>
            )}
            {scoreEditMode === "noteInput" && notationTool === "rest" && effectiveStaffHover && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-10"
                width={totalWidth}
                height={SCORE_CONTENT_HEIGHT}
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
                height={SCORE_CONTENT_HEIGHT}
              >
                <ScoreInputCaretOverlay
                  caret={inputCaret}
                  duration={notationDuration}
                  dotted={notationDotted}
                  measureBeats={measureBeats}
                  paddingLeft={PADDING_LEFT}
                  measureWidths={measureWidths}
                  contentHeight={SCORE_CONTENT_HEIGHT}
                />
              </svg>
            )}
            {selectedNoteIds.length > 0 && (
              <svg
                className="pointer-events-none absolute left-0 top-0 z-[5]"
                width={totalWidth}
                height={SCORE_CONTENT_HEIGHT}
              >
                {notes
                  .filter((n) => selectedNoteIds.includes(n.id) && n.velocity > 0)
                  .map((n) => {
                    const measure = Math.floor(n.time / measureBeats);
                    const clef = noteStaffClef(n);
                    const snapY = staffYFromPitch(n.pitch, clef);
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
                <StaffLabelMargin label={inst.label} />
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
