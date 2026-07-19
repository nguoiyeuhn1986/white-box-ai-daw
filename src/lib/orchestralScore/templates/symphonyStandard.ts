import {
  BASS_CLARINET_TRANSPOSITION,
  BB_CLARINET_TRANSPOSITION,
  CONTRABASS_TRANSPOSITION,
  CONTRABASSOON_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  BB_TRUMPET_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  buildTemplateFromSeeds,
  grandStaffPair,
  singleStaff,
  type InstrumentTemplateSeed,
} from "@/lib/orchestralScore/templates/instrumentStaffTemplates";

function ww(
  templateKey: string,
  displayName: string,
  shortName: string,
  order: number,
  clef: "treble" | "alto" | "bass" = "treble",
  visible = true,
  transposition?: InstrumentTemplateSeed["transposition"]
): InstrumentTemplateSeed {
  return {
    templateKey,
    displayName,
    shortName,
    family: "woodwinds",
    scoreOrder: order,
    staves: singleStaff(clef),
    visible,
    legacyTrackId: templateKey,
    transposition,
  };
}

function br(
  templateKey: string,
  displayName: string,
  shortName: string,
  order: number,
  visible = true,
  transposition?: InstrumentTemplateSeed["transposition"]
): InstrumentTemplateSeed {
  return {
    templateKey,
    displayName,
    shortName,
    family: "brass",
    scoreOrder: order,
    staves: singleStaff("treble"),
    visible,
    legacyTrackId: templateKey,
    transposition,
  };
}

function str(
  templateKey: string,
  displayName: string,
  shortName: string,
  order: number,
  clef: "treble" | "alto" | "bass" = "treble",
  visible = true,
  transposition?: InstrumentTemplateSeed["transposition"]
): InstrumentTemplateSeed {
  return {
    templateKey,
    displayName,
    shortName,
    family: "strings",
    scoreOrder: order,
    staves: singleStaff(clef),
    visible,
    legacyTrackId: templateKey,
    transposition,
  };
}

function ch(
  templateKey: string,
  displayName: string,
  shortName: string,
  order: number,
  clef: "treble" | "bass" = "treble",
  visible = false
): InstrumentTemplateSeed {
  return {
    templateKey,
    displayName,
    shortName,
    family: "choir",
    scoreOrder: order,
    staves: singleStaff(clef),
    visible,
    legacyTrackId: templateKey,
  };
}

export function symphonyStandardSeeds(): InstrumentTemplateSeed[] {
  let o = 10;
  const next = () => o++ * 10;
  return [
    ww("piccolo", "Piccolo", "Picc.", next(), "treble", true, PICCOLO_TRANSPOSITION),
    ww("flute", "Flute 1", "Fl. 1", next()),
    ww("flute2", "Flute 2", "Fl. 2", next()),
    ww("oboe", "Oboe 1", "Ob. 1", next()),
    ww("oboe2", "Oboe 2", "Ob. 2", next()),
    ww("english_horn", "English Horn", "E.H.", next(), "treble", true),
    ww("clarinet", "Clarinet in Bb 1", "Cl. 1", next(), "treble", true, BB_CLARINET_TRANSPOSITION),
    ww("clarinet2", "Clarinet in Bb 2", "Cl. 2", next(), "treble", true, BB_CLARINET_TRANSPOSITION),
    ww("bass_clarinet", "Bass Clarinet", "B.Cl.", next(), "treble", true, BASS_CLARINET_TRANSPOSITION),
    ww("bassoon", "Bassoon 1", "Bsn. 1", next(), "bass"),
    ww("bassoon2", "Bassoon 2", "Bsn. 2", next(), "bass"),
    ww("contrabassoon", "Contrabassoon", "Cbsn.", next(), "bass", true, CONTRABASSOON_TRANSPOSITION),
    br("horn", "Horn in F 1", "Hn. 1", next(), true, HORN_IN_F_TRANSPOSITION),
    br("horn_2", "Horn in F 2", "Hn. 2", next(), true, HORN_IN_F_TRANSPOSITION),
    br("horn_3", "Horn in F 3", "Hn. 3", next(), true, HORN_IN_F_TRANSPOSITION),
    br("horn_4", "Horn in F 4", "Hn. 4", next(), true, HORN_IN_F_TRANSPOSITION),
    br("trumpet", "Trumpet in Bb 1", "Tpt. 1", next(), true, BB_TRUMPET_TRANSPOSITION),
    br("trumpet2", "Trumpet in Bb 2", "Tpt. 2", next(), true, BB_TRUMPET_TRANSPOSITION),
    br("trombone", "Trombone 1", "Tbn. 1", next()),
    br("trombone2", "Trombone 2", "Tbn. 2", next()),
    br("bass_trombone", "Bass Trombone", "B.Tbn.", next(), true),
    br("tuba", "Tuba", "Tba.", next()),
    {
      templateKey: "timpani",
      displayName: "Timpani",
      shortName: "Timp.",
      family: "percussion",
      scoreOrder: next(),
      staves: singleStaff("percussion", "percussion"),
      visible: true,
      legacyTrackId: "timpani",
    },
    {
      templateKey: "percussion",
      displayName: "Percussion",
      shortName: "Perc.",
      family: "percussion",
      scoreOrder: next(),
      staves: singleStaff("percussion", "percussion"),
      visible: true,
      legacyTrackId: "cymbal",
    },
    ch("choir_soprano", "Soprano", "Sopr.", next(), "treble", false),
    ch("choir_alto", "Alto", "A.", next(), "treble", false),
    ch("choir_tenor", "Tenor", "T.", next(), "treble", false),
    ch("choir_bass", "Bass", "B.", next(), "bass", false),
    {
      templateKey: "harp",
      displayName: "Harp",
      shortName: "Hp.",
      family: "strings",
      scoreOrder: next(),
      staves: grandStaffPair(),
      visible: true,
      legacyTrackId: "harp",
    },
    {
      templateKey: "celesta",
      displayName: "Celesta",
      shortName: "Cel.",
      family: "keyboard",
      scoreOrder: next(),
      staves: grandStaffPair(),
      visible: true,
      legacyTrackId: "celesta",
    },
    {
      templateKey: "piano",
      displayName: "Piano",
      shortName: "Pno.",
      family: "keyboard",
      scoreOrder: next(),
      staves: grandStaffPair(),
      visible: true,
      legacyTrackId: "piano",
      supportsPedalNotation: true,
    },
    {
      templateKey: "organ",
      displayName: "Organ",
      shortName: "Org.",
      family: "keyboard",
      scoreOrder: next(),
      staves: grandStaffPair(),
      visible: false,
      legacyTrackId: "organ",
    },
    str("violin1", "Violin I", "Vln. I", next(), "treble"),
    str("violin2", "Violin II", "Vln. II", next(), "treble"),
    str("viola", "Viola", "Vla.", next(), "alto"),
    str("cello", "Cello", "Vc.", next(), "bass"),
    str("contrabass", "Contrabass", "Cb.", next(), "bass", true, CONTRABASS_TRANSPOSITION),
  ];
}

export function buildSymphonyStandardTemplate(projectId: string) {
  return buildTemplateFromSeeds(projectId, symphonyStandardSeeds());
}

export function countVisibleStaves(projectId: string): number {
  const built = buildSymphonyStandardTemplate(projectId);
  return built.staves.filter((s) => s.visible).length;
}
