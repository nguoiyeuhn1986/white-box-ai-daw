/**
 * Phase 5.7 — Rhythm, articulation, and dynamic notation projection planner.
 *
 * Builds a complete proposed notation plan from voicing/texture/source inputs.
 * Does not apply to canonical score state (Phase 5.8).
 */

import {
  addRational,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ArticulationKind } from "@/types/expressiveMarks";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import {
  articulationSupportedForFamily,
  densityToDynamic,
  isApprovedExpressionText,
  roleArticulationPolicy,
  sectionModeToExpressionText,
} from "./expressionProjectionPolicy";
import type {
  DestinationInventory,
  NotationProjectionPlan,
  PlanNotationProjectionResult,
  ProposedArticulation,
  ProposedDynamic,
  ProposedGeneratedMark,
  ProposedGeneratedNote,
  ProposedHairpin,
  ProposedExpressionText,
  ProposedSectionModeSpan,
  SerializableNotationProjectionInput,
} from "./projectionTypes";
import type { GenerationLocalId, GenerationSourceReference } from "./types";

function slotKey(
  trackId: string,
  staffId: string,
  voiceId: string,
  measureId: string,
  position: Rational
): string {
  const p = normalizeRational(position);
  return `${trackId}|${staffId}|${voiceId}|${measureId}|${p.numerator}/${p.denominator}`;
}

function dynamicLaneKey(
  staffId: string,
  measureId: string,
  position: Rational
): string {
  const p = normalizeRational(position);
  return `${staffId}|${measureId}|${p.numerator}/${p.denominator}`;
}

function measureIndex(
  measureId: MeasureId,
  order: readonly MeasureId[]
): number {
  const idx = order.findIndex((m) => String(m) === String(measureId));
  return idx < 0 ? Number.MAX_SAFE_INTEGER : idx;
}

function compareAnchors(
  a: { measureId: MeasureId; position: Rational },
  b: { measureId: MeasureId; position: Rational },
  order: readonly MeasureId[]
): number {
  const mi = measureIndex(a.measureId, order);
  const mj = measureIndex(b.measureId, order);
  if (mi !== mj) return mi - mj;
  return compareRational(a.position, b.position);
}

function freezePlan(plan: NotationProjectionPlan): NotationProjectionPlan {
  return Object.freeze({
    ...plan,
    notes: Object.freeze(
      [...plan.notes].sort((a, b) =>
        String(a.localId).localeCompare(String(b.localId))
      )
    ),
    marks: Object.freeze(
      [...plan.marks].sort((a, b) =>
        String(a.localId).localeCompare(String(b.localId))
      )
    ),
    diagnostics: sortGenerationDiagnostics(plan.diagnostics),
  });
}

function resolveStaff(
  voice: SerializableNotationProjectionInput["voices"][number],
  soundingMidi: number
): { staffId: typeof voice.staffId; ok: boolean } {
  if (!voice.lowerStaffId) {
    return { staffId: voice.staffId, ok: true };
  }
  // Paired staff: lower register → lower staff (independent of clef).
  return {
    staffId: soundingMidi < 60 ? voice.lowerStaffId : voice.staffId,
    ok: true,
  };
}

function noteFitsMeasure(
  position: Rational,
  duration: Rational,
  measureDuration: Rational | undefined
): boolean {
  if (!measureDuration) return false;
  const end = addRational(position, duration);
  return compareRational(end, measureDuration) <= 0;
}

function validateDestinationPresence(
  input: SerializableNotationProjectionInput,
  diagnostics: ReturnType<typeof generationDiagnostic>[]
): boolean {
  let ok = true;
  const dest = input.destination;
  const measureSet = new Set(dest.measureIds.map(String));
  const trackSet = new Set(dest.trackIds.map(String));
  const staffSet = new Set(dest.staffIds.map(String));
  const voiceSet = new Set(dest.voiceIds.map(String));

  for (const v of input.voices) {
    if (!trackSet.has(String(v.trackId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID,
          "error",
          "Voice trackId not in destination inventory",
          [String(v.trackId)]
        )
      );
      ok = false;
    }
    if (!staffSet.has(String(v.staffId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID,
          "error",
          "Voice staffId not in destination inventory",
          [String(v.staffId)]
        )
      );
      ok = false;
    }
    if (v.lowerStaffId && !staffSet.has(String(v.lowerStaffId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID,
          "error",
          "Paired lower staffId not in destination inventory",
          [String(v.lowerStaffId)]
        )
      );
      ok = false;
    }
    if (!voiceSet.has(String(v.voiceId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID,
          "error",
          "Voice voiceId not in destination inventory",
          [String(v.voiceId)]
        )
      );
      ok = false;
    }
  }

  for (const n of input.sourceNotes) {
    if (!measureSet.has(String(n.measureId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_MEASURE_MISSING,
          "error",
          "Source note measure missing from destination",
          [String(n.measureId), String(n.noteId)]
        )
      );
      ok = false;
    }
  }
  return ok;
}

/**
 * Project rhythm, articulations, dynamics, hairpins, and expression into a
 * non-canonical notation plan.
 */
export function planNotationProjection(
  input: SerializableNotationProjectionInput
): PlanNotationProjectionResult {
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];
  let hardFailure = false;

  if (!input.seed) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_DETERMINISM_FAILURE,
        "error",
        "Notation projection requires a non-empty seed",
        []
      )
    );
    return {
      status: "rejected",
      plan: freezePlan({
        notes: [],
        marks: [],
        diagnostics,
        seed: "",
      }),
    };
  }

  if (!validateDestinationPresence(input, diagnostics)) {
    hardFailure = true;
  }

  if (input.allowRhythmAdaptation && !input.preserveSourceRhythm) {
    // Only identity adaptation is validated in Phase 5.7 scope.
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_RHYTHM_UNSUPPORTED_TRANSFORM,
        "error",
        "Rhythm adaptation beyond identity is not supported in Phase 5.7",
        []
      )
    );
    hardFailure = true;
  }

  const sourceById = new Map(
    input.sourceNotes.map((n) => [String(n.noteId), n] as const)
  );
  const voices = [...input.voices].sort((a, b) =>
    String(a.assignmentId).localeCompare(String(b.assignmentId))
  );

  const notes: ProposedGeneratedNote[] = [];
  const occupied = new Set(input.destination.occupiedSlots?.map(String) ?? []);
  const localIds = new Set<string>();

  for (const voice of voices) {
    const noteIds = [...voice.sourceNoteIds].sort((a, b) =>
      String(a).localeCompare(String(b))
    );
    // Preserve source order for melody when flagged
    const orderedIds =
      voice.role === "primaryMelody" || voice.role === "secondaryMelody"
        ? [...voice.sourceNoteIds]
        : noteIds;

    for (let i = 0; i < orderedIds.length; i += 1) {
      const srcId = orderedIds[i]!;
      const src = sourceById.get(String(srcId));
      if (!src) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
            "error",
            "Projection source note not found",
            [String(srcId)]
          )
        );
        hardFailure = true;
        continue;
      }

      const position = normalizeRational(src.position);
      const duration = normalizeRational(src.duration);

      if (input.preserveSourceRhythm) {
        // onset/duration from source only — no quantization/shortening
      }

      const measureDur =
        input.destination.measureDurations[String(src.measureId)];
      if (!noteFitsMeasure(position, duration, measureDur)) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RHYTHM_OVERFLOW,
            "error",
            "Proposed note overflows measure duration",
            [String(src.noteId), String(src.measureId)]
          )
        );
        hardFailure = true;
        continue;
      }

      const { staffId } = resolveStaff(voice, voice.soundingMidi);

      if (
        voice.soundingMidi < voice.rangeLowMidi ||
        voice.soundingMidi > voice.rangeHighMidi
      ) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_UNPLAYABLE,
            "error",
            "Projected pitch outside instrument range",
            [String(voice.assignmentId), String(voice.soundingMidi)]
          )
        );
        hardFailure = true;
      }

      const key = slotKey(
        String(voice.trackId),
        String(staffId),
        String(voice.voiceId),
        String(src.measureId),
        position
      );
      if (occupied.has(key)) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_DESTINATION_COLLISION,
            "error",
            "Destination content collision at slot",
            [key]
          )
        );
        hardFailure = true;
        continue;
      }
      occupied.add(key);

      const localId = asGenerationLocalId(
        `proj-note-${String(voice.assignmentId)}-${String(src.noteId)}-${i}`
      );
      if (localIds.has(String(localId))) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
            "error",
            "Duplicate proposed note localId",
            [String(localId)]
          )
        );
        hardFailure = true;
        continue;
      }
      localIds.add(String(localId));

      notes.push(
        Object.freeze({
          localId,
          sourceRefs: Object.freeze([{ noteId: src.noteId }]),
          assignmentId: voice.assignmentId,
          instrumentId: voice.instrumentId,
          trackId: voice.trackId,
          staffId,
          voiceId: voice.voiceId,
          measureId: src.measureId,
          position,
          duration,
          pitch: voice.pitch,
          role: voice.role,
        })
      );
    }
  }

  const marks: ProposedGeneratedMark[] = [];
  const articulationKeys = new Set<string>();
  const dynamicLanes = new Set<string>();

  // Source + role articulations
  for (const voice of voices) {
    const voiceNotes = notes.filter(
      (n) => String(n.assignmentId) === String(voice.assignmentId)
    );
    for (let i = 0; i < voiceNotes.length; i += 1) {
      const note = voiceNotes[i]!;
      const srcId = note.sourceRefs[0]?.noteId;
      const src = srcId ? sourceById.get(String(srcId)) : undefined;
      const kinds: ArticulationKind[] = [];

      if (src?.articulations?.length) {
        for (const k of src.articulations) {
          kinds.push(k);
        }
      } else {
        const policyKind = roleArticulationPolicy(voice.role, {
          phraseFinal: i === voiceNotes.length - 1,
        });
        if (policyKind) kinds.push(policyKind);
      }

      // Deduplicate kinds on one target
      const unique = [...new Set(kinds)].sort((a, b) => a.localeCompare(b));
      for (const kind of unique) {
        const family =
          voice.role === "percussionPulse" ? "percussion" : "pitched";
        if (!articulationSupportedForFamily(family, kind)) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_ARTICULATION_UNSUPPORTED,
              "error",
              `Unsupported articulation ${kind} for instrument role`,
              [String(note.localId), kind]
            )
          );
          hardFailure = true;
          continue;
        }
        const artKey = `${String(note.localId)}|${kind}`;
        if (articulationKeys.has(artKey)) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_ARTICULATION_DUPLICATE,
              "error",
              "Duplicate articulation on one target",
              [String(note.localId), kind]
            )
          );
          hardFailure = true;
          continue;
        }
        articulationKeys.add(artKey);
        const art: ProposedArticulation = Object.freeze({
          mark: "articulation" as const,
          localId: asGenerationLocalId(
            `proj-art-${String(note.localId)}-${kind}`
          ),
          kind,
          targetLocalIds: Object.freeze([note.localId]),
          provenance: src?.articulations?.includes(kind)
            ? ("preserved" as const)
            : ("newlyProposed" as const),
          sourceRefs: Object.freeze([...note.sourceRefs]),
        });
        if (localIds.has(String(art.localId))) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
              "error",
              "Duplicate mark localId",
              [String(art.localId)]
            )
          );
          hardFailure = true;
          continue;
        }
        localIds.add(String(art.localId));
        marks.push(art);
      }
    }
  }

  // Detect duplicate articulations intentionally (same kind twice in source)
  for (const src of input.sourceNotes) {
    if (!src.articulations) continue;
    const counts = new Map<string, number>();
    for (const k of src.articulations) {
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [k, c] of counts) {
      if (c > 1) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_ARTICULATION_DUPLICATE,
            "error",
            "Duplicate articulation in source projection input",
            [String(src.noteId), k]
          )
        );
        hardFailure = true;
      }
    }
  }

  // Source dynamics
  for (const dyn of [...(input.sourceDynamics ?? [])].sort((a, b) =>
    dynamicLaneKey(String(a.staffId), String(a.measureId), a.position).localeCompare(
      dynamicLaneKey(String(b.staffId), String(b.measureId), b.position)
    )
  )) {
    const lane = dynamicLaneKey(
      String(dyn.staffId),
      String(dyn.measureId),
      dyn.position
    );
    if (dynamicLanes.has(lane)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_DYNAMIC_CONFLICT,
          "error",
          "Conflicting dynamic at exact staff/time lane",
          [lane]
        )
      );
      hardFailure = true;
      continue;
    }
    dynamicLanes.add(lane);
    const mark: ProposedDynamic = Object.freeze({
      mark: "dynamic" as const,
      localId: asGenerationLocalId(
        `proj-dyn-${lane}-${dyn.kind}`
      ),
      kind: dyn.kind,
      instrumentId: dyn.instrumentId,
      staffId: dyn.staffId,
      measureId: dyn.measureId,
      position: normalizeRational(dyn.position),
      provenance: "preserved" as const,
      sourceMarkId: dyn.sourceMarkId,
      sourceRefs: Object.freeze([...(dyn.sourceRefs ?? [])]),
    });
    localIds.add(String(mark.localId));
    marks.push(mark);
  }

  // Density-based dynamics / hairpins
  for (const cue of [...(input.densityCues ?? [])].sort((a, b) =>
    compareAnchors(a.position, b.position, input.measureOrder)
  )) {
    const mapped = densityToDynamic(cue.fromDensity, cue.toDensity);
    const voice = voices[0];
    if (!voice) continue;
    if (mapped.dynamic) {
      const lane = dynamicLaneKey(
        String(voice.staffId),
        String(cue.position.measureId),
        cue.position.position
      );
      if (!dynamicLanes.has(lane)) {
        dynamicLanes.add(lane);
        const mark: ProposedDynamic = Object.freeze({
          mark: "dynamic" as const,
          localId: asGenerationLocalId(`proj-dyn-density-${lane}`),
          kind: mapped.dynamic,
          instrumentId: voice.instrumentId,
          staffId: voice.staffId,
          measureId: cue.position.measureId,
          position: normalizeRational(cue.position.position),
          provenance: "newlyProposed" as const,
          sourceRefs: Object.freeze([]),
        });
        localIds.add(String(mark.localId));
        marks.push(mark);
      }
    }
    if (mapped.hairpin) {
      const endPos = {
        measureId: cue.position.measureId,
        position: addRational(cue.position.position, normalizeRational({ numerator: 1, denominator: 4 })),
      };
      const hp: ProposedHairpin = Object.freeze({
        mark: "hairpin" as const,
        localId: asGenerationLocalId(
          `proj-hp-density-${String(cue.position.measureId)}-${mapped.hairpin}`
        ),
        kind: mapped.hairpin,
        instrumentId: voice.instrumentId,
        staffId: voice.staffId,
        start: cue.position,
        end: endPos,
        provenance: "newlyProposed" as const,
        sourceRefs: Object.freeze([]),
      });
      marks.push(hp);
      localIds.add(String(hp.localId));
    }
  }

  // Source hairpins
  const hairpins: ProposedHairpin[] = [];
  for (const hp of [...(input.sourceHairpins ?? [])].sort((a, b) =>
    String(a.sourceMarkId ?? "").localeCompare(String(b.sourceMarkId ?? ""))
  )) {
    if (compareAnchors(hp.start, hp.end, input.measureOrder) >= 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_HAIRPIN_INVALID,
          "error",
          "Hairpin start must precede end",
          [String(hp.sourceMarkId ?? "hairpin")]
        )
      );
      hardFailure = true;
      continue;
    }
    const proposed: ProposedHairpin = Object.freeze({
      mark: "hairpin" as const,
      localId: asGenerationLocalId(
        `proj-hp-${String(hp.sourceMarkId ?? `${String(hp.staffId)}-${hp.kind}`)}`
      ),
      kind: hp.kind,
      instrumentId: hp.instrumentId,
      staffId: hp.staffId,
      start: hp.start,
      end: hp.end,
      provenance: "preserved" as const,
      sourceMarkId: hp.sourceMarkId,
      sourceRefs: Object.freeze([...(hp.sourceRefs ?? [])]),
    });
    hairpins.push(proposed);
  }

  // Hairpin overlap rejection (same staff)
  for (let i = 0; i < hairpins.length; i += 1) {
    for (let j = i + 1; j < hairpins.length; j += 1) {
      const a = hairpins[i]!;
      const b = hairpins[j]!;
      if (String(a.staffId) !== String(b.staffId)) continue;
      const aStartsBeforeBEnd =
        compareAnchors(a.start, b.end, input.measureOrder) < 0;
      const bStartsBeforeAEnd =
        compareAnchors(b.start, a.end, input.measureOrder) < 0;
      if (aStartsBeforeBEnd && bStartsBeforeAEnd) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_HAIRPIN_OVERLAP,
            "error",
            "Conflicting overlapping hairpin spans",
            [String(a.localId), String(b.localId)]
          )
        );
        hardFailure = true;
      }
    }
  }
  marks.push(...hairpins);

  // Section mode + expression text
  for (const dir of [...(input.sectionDirectives ?? [])].sort((a, b) =>
    String(a.id).localeCompare(String(b.id))
  )) {
    const span: ProposedSectionModeSpan = Object.freeze({
      mark: "sectionMode" as const,
      localId: asGenerationLocalId(`proj-sec-${String(dir.id)}`),
      mode: dir.mode,
      assignmentId: dir.assignmentId,
      instrumentId: dir.instrumentId,
      start: dir.start,
      end: dir.end,
      laneIds: dir.laneIds ? Object.freeze([...dir.laneIds]) : undefined,
      provenance: "newlyProposed" as const,
      sourceRefs: Object.freeze([...dir.sourceRefs]),
    });
    marks.push(span);
    localIds.add(String(span.localId));

    const text = sectionModeToExpressionText(dir.mode);
    if (!isApprovedExpressionText(text)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_EXPRESSION_UNSUPPORTED,
          "error",
          "Expression text not in approved policy set",
          [text]
        )
      );
      hardFailure = true;
      continue;
    }
    const voice = voices.find(
      (v) => String(v.assignmentId) === String(dir.assignmentId)
    );
    const expr: ProposedExpressionText = Object.freeze({
      mark: "expressionText" as const,
      localId: asGenerationLocalId(`proj-expr-${String(dir.id)}`),
      text,
      category: "technique" as const,
      instrumentId: dir.instrumentId,
      staffId: voice?.staffId ?? asStaffFallback(input.destination),
      measureId: dir.start.measureId,
      position: normalizeRational(dir.start.position),
      provenance: "newlyProposed" as const,
      sourceRefs: Object.freeze([...dir.sourceRefs]),
    });
    marks.push(expr);
    localIds.add(String(expr.localId));
  }

  // Unsupported arco/pizz when not permitted
  if (!input.allowArcoPizz) {
    for (const m of marks) {
      if (
        m.mark === "expressionText" &&
        (m.text === "arco" || m.text === "pizz.")
      ) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_EXPRESSION_UNSUPPORTED,
            "error",
            "arco/pizz. not permitted by strategy",
            [String(m.localId)]
          )
        );
        hardFailure = true;
      }
    }
  }

  // Dangling mark refs
  const noteIdSet = new Set(notes.map((n) => String(n.localId)));
  for (const m of marks) {
    if (m.mark === "articulation") {
      for (const t of m.targetLocalIds) {
        if (!noteIdSet.has(String(t))) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_DANGLING_MARK,
              "error",
              "Articulation targets missing proposed note",
              [String(m.localId), String(t)]
            )
          );
          hardFailure = true;
        }
      }
    }
  }

  // No velocity / playback fields — structural check
  const planJsonProbe = JSON.stringify({ notes, marks });
  if (
    /"velocity"|playbackVelocity|midiVelocity/.test(planJsonProbe)
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_EXPRESSION_UNSUPPORTED,
        "error",
        "Playback velocity fields are forbidden in notation projection",
        []
      )
    );
    hardFailure = true;
  }

  const plan = freezePlan({
    notes,
    marks,
    diagnostics,
    seed: input.seed,
  });

  if (hardFailure) return { status: "rejected", plan };
  return { status: "success", plan };
}

function asStaffFallback(dest: DestinationInventory) {
  return dest.staffIds[0]!;
}

export function serializeNotationProjectionPlan(
  plan: NotationProjectionPlan
): string {
  return JSON.stringify(plan);
}

/** Map projected notes into Phase 5.1 ProposedGenerationEvent shape. */
export function projectedNotesToGenerationEvents(
  notes: readonly ProposedGeneratedNote[]
): import("./types").ProposedGenerationEvent[] {
  return notes.map((n) =>
    Object.freeze({
      localId: n.localId,
      sourceRefs: n.sourceRefs,
      destination: Object.freeze({
        instrumentId: n.instrumentId,
        trackId: n.trackId,
        staffId: n.staffId,
        voiceId: n.voiceId,
        measureId: n.measureId,
        position: n.position,
      }),
      pitch: n.pitch,
      duration: n.duration,
      role: n.role,
    })
  );
}

export type { GenerationLocalId, GenerationSourceReference };
