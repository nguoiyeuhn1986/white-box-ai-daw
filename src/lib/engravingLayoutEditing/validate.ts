/**
 * Phase 3J.1 — Pure validation for layout profiles, scopes, and units.
 */

import type {
  InstrumentId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import type {
  EngravingDirective,
  EngravingDirectiveScope,
  EngravingUnit,
  LayoutProfile,
} from "./types";

export type ValidationResult = {
  ok: boolean;
  diagnostics: readonly EngravingDiagnostic[];
};

function ok(): ValidationResult {
  return { ok: true, diagnostics: Object.freeze([]) };
}

function fail(
  ...diagnostics: EngravingDiagnostic[]
): ValidationResult {
  return { ok: false, diagnostics: Object.freeze(diagnostics) };
}

const STAFF_SPACE_MIN = 0;
const STAFF_SPACE_MAX = 64;
const MILLIMETER_MIN = 0;
const MILLIMETER_MAX = 1000;

export function validateLayoutProfile(
  profile: Readonly<LayoutProfile>
): ValidationResult {
  if (!profile.id || String(profile.id).trim() === "") {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
        "error",
        "Layout profile id is required"
      )
    );
  }
  if (!profile.name || profile.name.trim() === "") {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
        "error",
        "Layout profile name is required",
        [String(profile.id)]
      )
    );
  }
  if (profile.kind === "fullScore" && profile.target.type !== "fullScore") {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
        "error",
        "fullScore profile must target fullScore",
        [String(profile.id)]
      )
    );
  }
  if (profile.kind === "part") {
    if (profile.target.type !== "part") {
      return fail(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
          "error",
          "part profile must target a project instrument",
          [String(profile.id)]
        )
      );
    }
    if (
      !profile.target.projectInstrumentId ||
      String(profile.target.projectInstrumentId).trim() === ""
    ) {
      return fail(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
          "error",
          "part profile requires projectInstrumentId",
          [String(profile.id)]
        )
      );
    }
  }
  if (profile.kind === "custom" && profile.target.type !== "custom") {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
        "error",
        "custom profile must target custom",
        [String(profile.id)]
      )
    );
  }
  return ok();
}

export function validateEngravingDirectiveScope(
  scope: Readonly<EngravingDirectiveScope>
): ValidationResult {
  switch (scope.type) {
    case "document":
      return ok();
    case "measure":
      if (!scope.measureId || String(scope.measureId).trim() === "") {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
            "error",
            "measure scope requires measureId"
          )
        );
      }
      return ok();
    case "measureRange": {
      if (
        !scope.startMeasureId ||
        !scope.endMeasureId ||
        String(scope.startMeasureId).trim() === "" ||
        String(scope.endMeasureId).trim() === ""
      ) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
            "error",
            "measureRange scope requires start and end measure ids"
          )
        );
      }
      return ok();
    }
    case "instrument":
      if (!scope.instrumentId || String(scope.instrumentId).trim() === "") {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
            "error",
            "instrument scope requires instrumentId"
          )
        );
      }
      return ok();
    case "staff":
      if (
        !scope.instrumentId ||
        !scope.staffId ||
        String(scope.instrumentId).trim() === "" ||
        String(scope.staffId).trim() === ""
      ) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
            "error",
            "staff scope requires instrumentId and staffId"
          )
        );
      }
      return ok();
    case "family":
      if (!scope.familyId || scope.familyId.trim() === "") {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
            "error",
            "family scope requires familyId"
          )
        );
      }
      return ok();
    default:
      return fail(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
          "error",
          "Unknown engraving directive scope"
        )
      );
  }
}

export function validateEngravingUnit(
  unit: Readonly<EngravingUnit> | Readonly<{ unit: string; value: number }>
): ValidationResult {
  if (unit.unit === "pixel" || unit.unit === "px") {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PIXEL_UNIT_FORBIDDEN,
        "error",
        "Pixels are forbidden in canonical engraving directives"
      )
    );
  }
  if (unit.unit !== "staffSpace" && unit.unit !== "millimeter") {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID,
        "error",
        `Unsupported engraving unit "${unit.unit}"`
      )
    );
  }
  if (!Number.isFinite(unit.value)) {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID,
        "error",
        "Engraving unit value must be finite"
      )
    );
  }
  if (unit.unit === "staffSpace") {
    if (unit.value < STAFF_SPACE_MIN || unit.value > STAFF_SPACE_MAX) {
      return fail(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID,
          "error",
          `staffSpace value must be in [${STAFF_SPACE_MIN}, ${STAFF_SPACE_MAX}]`
        )
      );
    }
  }
  if (unit.unit === "millimeter") {
    if (unit.value < MILLIMETER_MIN || unit.value > MILLIMETER_MAX) {
      return fail(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_UNIT_INVALID,
          "error",
          `millimeter value must be in [${MILLIMETER_MIN}, ${MILLIMETER_MAX}]`
        )
      );
    }
  }
  return ok();
}

export type DirectiveTargetCatalog = {
  measureIds: ReadonlySet<string>;
  instrumentIds: ReadonlySet<string>;
  staffById: ReadonlyMap<string, { instrumentId: string }>;
  familyIds: ReadonlySet<string>;
  layoutProfileIds: ReadonlySet<string>;
};

export function validateDirectiveTargetExists(
  directive: Readonly<EngravingDirective>,
  catalog: Readonly<DirectiveTargetCatalog>
): ValidationResult {
  if (!catalog.layoutProfileIds.has(String(directive.layoutProfileId))) {
    return fail(
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_NOT_FOUND,
        "error",
        "Layout profile not found for directive",
        [String(directive.id), String(directive.layoutProfileId)]
      )
    );
  }
  const scopeResult = validateEngravingDirectiveScope(directive.scope);
  if (!scopeResult.ok) return scopeResult;

  const scope = directive.scope;
  switch (scope.type) {
    case "document":
      return ok();
    case "measure":
      if (!catalog.measureIds.has(String(scope.measureId))) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
            "error",
            "Measure target not found",
            [String(scope.measureId)]
          )
        );
      }
      return ok();
    case "measureRange":
      if (
        !catalog.measureIds.has(String(scope.startMeasureId)) ||
        !catalog.measureIds.has(String(scope.endMeasureId))
      ) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
            "error",
            "Measure-range target not found",
            [String(scope.startMeasureId), String(scope.endMeasureId)]
          )
        );
      }
      return ok();
    case "instrument":
      if (!catalog.instrumentIds.has(String(scope.instrumentId))) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
            "error",
            "Instrument target not found",
            [String(scope.instrumentId)]
          )
        );
      }
      return ok();
    case "staff": {
      const staff = catalog.staffById.get(String(scope.staffId));
      if (!staff) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
            "error",
            "Staff target not found",
            [String(scope.staffId)]
          )
        );
      }
      if (staff.instrumentId !== String(scope.instrumentId)) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
            "error",
            "Staff does not belong to instrument",
            [String(scope.staffId), String(scope.instrumentId)]
          )
        );
      }
      return ok();
    }
    case "family":
      if (!catalog.familyIds.has(scope.familyId)) {
        return fail(
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND,
            "error",
            "Family target not found",
            [scope.familyId]
          )
        );
      }
      return ok();
    default:
      return fail(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_SCOPE_INVALID,
          "error",
          "Unknown scope"
        )
      );
  }
}

export function assertNoCopiedMusicalContentInProfile(
  profile: Readonly<LayoutProfile>
): boolean {
  const serialized = JSON.stringify(profile);
  const forbidden = [
    '"notes"',
    '"tracks"',
    '"scoreEvents"',
    '"measureIds"',
    '"noteIds"',
    '"pageIndex"',
    '"systemIndex"',
    '"svg"',
    '"pixelX"',
    '"pixelY"',
  ];
  return !forbidden.some((key) => serialized.includes(key));
}

export type KnownIds = {
  measures?: readonly MeasureId[];
  instruments?: readonly InstrumentId[];
  staves?: readonly { id: StaffId; instrumentId: InstrumentId }[];
  families?: readonly string[];
};
