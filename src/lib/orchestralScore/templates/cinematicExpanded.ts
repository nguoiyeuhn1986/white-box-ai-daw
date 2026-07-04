import {
  buildTemplateFromSeeds,
  grandStaffPair,
  singleStaff,
  type InstrumentTemplateSeed,
} from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import { symphonyStandardSeeds } from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  BB_TRUMPET_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";

function extraSeed(
  templateKey: string,
  displayName: string,
  shortName: string,
  family: InstrumentTemplateSeed["family"],
  order: number,
  visible = false
): InstrumentTemplateSeed {
  return {
    templateKey,
    displayName,
    shortName,
    family,
    scoreOrder: order,
    staves:
      family === "keyboard" || templateKey === "harp"
        ? grandStaffPair()
        : singleStaff(
            family === "percussion"
              ? "percussion"
              : family === "strings" && templateKey === "viola"
                ? "alto"
                : "treble",
            family === "percussion" ? "percussion" : "main"
          ),
    visible,
    legacyTrackId: templateKey,
    transposition:
      templateKey === "clarinet" || templateKey.startsWith("clarinet")
        ? BB_CLARINET_TRANSPOSITION
        : templateKey.startsWith("horn")
          ? HORN_IN_F_TRANSPOSITION
          : templateKey.startsWith("trumpet")
            ? BB_TRUMPET_TRANSPOSITION
            : undefined,
  };
}

export function cinematicExpandedSeeds(): InstrumentTemplateSeed[] {
  const base = symphonyStandardSeeds();
  let order = 9000;
  const extras: InstrumentTemplateSeed[] = [];

  for (let i = 1; i <= 8; i++) {
    extras.push(
      extraSeed(`violin1_div_${i}`, `Violin I div ${i}`, `Vln.I.${i}`, "strings", order++, false)
    );
  }
  for (let i = 1; i <= 6; i++) {
    extras.push(
      extraSeed(`violin2_div_${i}`, `Violin II div ${i}`, `Vln.II.${i}`, "strings", order++, false)
    );
  }
  for (let i = 1; i <= 4; i++) {
    extras.push(
      extraSeed(`viola_div_${i}`, `Viola div ${i}`, `Vla.${i}`, "strings", order++, false)
    );
  }
  for (let i = 1; i <= 4; i++) {
    extras.push(
      extraSeed(`cello_div_${i}`, `Cello div ${i}`, `Vc.${i}`, "strings", order++, false)
    );
  }
  for (let i = 1; i <= 4; i++) {
    extras.push(
      extraSeed(`flute_div_${i}`, `Flute div ${i}`, `Fl.${i}`, "woodwinds", order++, false)
    );
  }
  for (let i = 1; i <= 4; i++) {
    extras.push(
      extraSeed(`clarinet_div_${i}`, `Clarinet div ${i}`, `Cl.${i}`, "woodwinds", order++, false)
    );
  }
  for (let i = 1; i <= 3; i++) {
    extras.push(
      extraSeed(`trumpet_${i}`, `Trumpet ${i}`, `Tpt.${i}`, "brass", order++, false)
    );
  }
  for (let i = 1; i <= 4; i++) {
    extras.push(
      extraSeed(`horn_${i}`, `Horn ${i}`, `Hn.${i}`, "brass", order++, false)
    );
  }

  const additional = [
    extraSeed("tubular_bells", "Tubular Bells", "Tub.", "percussion", order++, false),
    extraSeed("bass_drum", "Bass Drum", "B.D.", "percussion", order++, false),
    extraSeed("snare", "Snare Drum", "Sn.", "percussion", order++, false),
    extraSeed("triangle", "Triangle", "Tri.", "percussion", order++, false),
    extraSeed("string_ensemble", "String Ensemble", "Str.Ens.", "strings", order++, false),
    extraSeed("pizzicato", "Pizzicato Strings", "Pizz.", "strings", order++, false),
    extraSeed("tremolo_strings", "Tremolo Strings", "Trml.", "strings", order++, false),
  ];

  return [...base, ...extras, ...additional];
}

export function buildCinematicExpandedTemplate(projectId: string) {
  return buildTemplateFromSeeds(projectId, cinematicExpandedSeeds());
}

export function countCinematicStaves(projectId: string): {
  total: number;
  visible: number;
  hidden: number;
} {
  const built = buildCinematicExpandedTemplate(projectId);
  const visible = built.staves.filter((s) => s.visible).length;
  return {
    total: built.staves.length,
    visible,
    hidden: built.staves.length - visible,
  };
}
