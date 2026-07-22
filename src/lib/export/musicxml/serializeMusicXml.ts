/**
 * Phase 7.2 — Serialize semantic MusicXML projection to deterministic XML.
 */

import type { ExportSerializationContext, ExportSerializedArtifact } from "@/lib/export/types";
import {
  elementNode,
  serializeXmlDocument,
  textNode,
  type XmlNode,
} from "./xml/writer";
import {
  MUSICXML_DOCTYPE,
  MUSICXML_FILE_EXTENSION,
  MUSICXML_MIME_TYPE,
} from "./xml/constants";
import type {
  MusicXmlAttributesProjection,
  MusicXmlDirectionProjection,
  MusicXmlExportProjection,
  MusicXmlMeasureProjection,
  MusicXmlNoteProjection,
  MusicXmlNotationsProjection,
  MusicXmlPartProjection,
  MusicXmlPitchProjection,
  MusicXmlScorePartProjection,
} from "./types";
import { validateMusicXmlOutput } from "./validateMusicXml";

function pitchNodes(pitch: MusicXmlPitchProjection): XmlNode[] {
  if (pitch.kind === "unpitched") {
    return [
      elementNode("unpitched", undefined, [
        elementNode("display-step", undefined, [textNode(pitch.displayStep)]),
        elementNode("display-octave", undefined, [
          textNode(String(pitch.displayOctave)),
        ]),
      ]),
    ];
  }
  const children: XmlNode[] = [elementNode("step", undefined, [textNode(pitch.step)])];
  if (pitch.alter !== undefined) {
    children.push(elementNode("alter", undefined, [textNode(String(pitch.alter))]));
  }
  children.push(elementNode("octave", undefined, [textNode(String(pitch.octave))]));
  return [elementNode("pitch", undefined, children)];
}

function notationsNode(notations: MusicXmlNotationsProjection): XmlNode {
  const children: XmlNode[] = [];
  if (notations.tied?.length) {
    for (const tie of notations.tied) {
      children.push(elementNode("tied", { type: tie.type }));
    }
  }
  if (notations.slur?.length) {
    for (const slur of notations.slur) {
      children.push(
        elementNode("slur", { type: slur.type, number: slur.number })
      );
    }
  }
  if (notations.articulations?.length) {
    children.push(
      elementNode(
        "articulations",
        undefined,
        notations.articulations.map((art) => elementNode(art.kind))
      )
    );
  }
  if (notations.dynamics?.length) {
    children.push(
      elementNode(
        "dynamics",
        undefined,
        notations.dynamics.map((dyn) => elementNode(dyn.kind))
      )
    );
  }
  if (notations.tuplet) {
    children.push(
      elementNode("tuplet", {
        type: notations.tuplet.type,
        bracket: notations.tuplet.bracket ? "yes" : "no",
        ...(notations.tuplet.showNumber
          ? { "show-number": notations.tuplet.showNumber }
          : {}),
      })
    );
  }
  if (notations.arpeggiate) {
    children.push(
      elementNode(
        notations.arpeggiate.nonArpeggiate ? "non-arpeggiate" : "arpeggiate",
        notations.arpeggiate.direction
          ? { direction: notations.arpeggiate.direction }
          : undefined
      )
    );
  }
  if (notations.tremolo) {
    children.push(
      elementNode("ornaments", undefined, [
        elementNode("tremolo", undefined, [
          textNode(String(notations.tremolo.strokes)),
        ]),
      ])
    );
  }
  if (notations.glissando?.length) {
    for (const gliss of notations.glissando) {
      children.push(
        elementNode("glissando", { type: gliss.type }, [
          textNode(gliss.text ?? "gliss."),
        ])
      );
    }
  }
  if (notations.slide?.length) {
    for (const slide of notations.slide) {
      children.push(
        elementNode("slide", { type: slide.type }, [
          textNode(slide.text ?? "slide"),
        ])
      );
    }
  }
  return elementNode("notations", undefined, children);
}

function noteNode(note: MusicXmlNoteProjection): XmlNode {
  const children: XmlNode[] = [];
  if (note.grace) {
    children.push(elementNode("grace", note.grace.slash ? { slash: "yes" } : undefined));
  }
  if (note.chord) children.push(elementNode("chord"));
  if (note.rest) {
    children.push(elementNode("rest"));
  } else if (note.pitch) {
    children.push(...pitchNodes(note.pitch));
  }
  children.push(
    elementNode("duration", undefined, [textNode(String(note.duration))])
  );
  if (note.tie?.length) {
    for (const tie of note.tie) {
      children.push(elementNode("tie", { type: tie.type }));
    }
  }
  if (note.voice !== undefined) {
    children.push(elementNode("voice", undefined, [textNode(String(note.voice))]));
  }
  if (note.type) {
    children.push(elementNode("type", undefined, [textNode(note.type)]));
  }
  if (note.dots) {
    for (let i = 0; i < note.dots; i++) children.push(elementNode("dot"));
  }
  if (note.staff !== undefined) {
    children.push(elementNode("staff", undefined, [textNode(String(note.staff))]));
  }
  if (note.timeModification) {
    children.push(
      elementNode("time-modification", undefined, [
        elementNode("actual-notes", undefined, [
          textNode(String(note.timeModification.actualNotes)),
        ]),
        elementNode("normal-notes", undefined, [
          textNode(String(note.timeModification.normalNotes)),
        ]),
      ])
    );
  }
  if (note.stem) {
    children.push(elementNode("stem", undefined, [textNode(note.stem)]));
  }
  if (note.notehead) {
    children.push(
      elementNode("notehead", undefined, [textNode(note.notehead)])
    );
  }
  if (note.beams?.length) {
    for (const beam of note.beams) {
      children.push(
        elementNode("beam", { number: beam.number }, [textNode(beam.type)])
      );
    }
  }
  if (note.notations) {
    children.push(notationsNode(note.notations));
  }
  return elementNode("note", undefined, children);
}

function attributesNode(attrs: MusicXmlAttributesProjection): XmlNode {
  const children: XmlNode[] = [];
  if (attrs.divisions !== undefined) {
    children.push(
      elementNode("divisions", undefined, [textNode(String(attrs.divisions))])
    );
  }
  if (attrs.key) {
    children.push(
      elementNode("key", undefined, [
        elementNode("fifths", undefined, [textNode(String(attrs.key.fifths))]),
        ...(attrs.key.mode
          ? [elementNode("mode", undefined, [textNode(attrs.key.mode)])]
          : []),
      ])
    );
  }
  if (attrs.time) {
    children.push(
      elementNode("time", undefined, [
        elementNode("beats", undefined, [textNode(String(attrs.time.beats))]),
        elementNode("beat-type", undefined, [
          textNode(String(attrs.time.beatType)),
        ]),
      ])
    );
  }
  if (attrs.staves !== undefined) {
    children.push(
      elementNode("staves", undefined, [textNode(String(attrs.staves))])
    );
  }
  if (attrs.clefs?.length) {
    for (const clef of attrs.clefs) {
      children.push(
        elementNode(
          "clef",
          clef.number !== undefined ? { number: clef.number } : undefined,
          [
            elementNode("sign", undefined, [textNode(clef.sign)]),
            ...(clef.line !== undefined
              ? [elementNode("line", undefined, [textNode(String(clef.line))])]
              : []),
          ]
        )
      );
    }
  }
  if (attrs.transpose) {
    children.push(
      elementNode("transpose", undefined, [
        ...(attrs.transpose.diatonic !== undefined
          ? [
              elementNode("diatonic", undefined, [
                textNode(String(attrs.transpose.diatonic)),
              ]),
            ]
          : []),
        elementNode("chromatic", undefined, [
          textNode(String(attrs.transpose.chromatic)),
        ]),
        ...(attrs.transpose.octaveChange !== undefined
          ? [
              elementNode("octave-change", undefined, [
                textNode(String(attrs.transpose.octaveChange)),
              ]),
            ]
          : []),
      ])
    );
  }
  return elementNode("attributes", undefined, children);
}

function directionNode(direction: MusicXmlDirectionProjection): XmlNode {
  const directionTypes: XmlNode[] = [];
  if (direction.metronome) {
    directionTypes.push(
      elementNode("metronome", undefined, [
        elementNode("beat-unit", undefined, [
          textNode(direction.metronome.beatUnit),
        ]),
        ...(direction.metronome.dotted
          ? [elementNode("beat-unit-dot")]
          : []),
        elementNode("per-minute", undefined, [
          textNode(String(direction.metronome.perMinute)),
        ]),
      ])
    );
  }
  if (direction.words) {
    directionTypes.push(
      elementNode("words", undefined, [textNode(direction.words)])
    );
  }
  if (direction.dynamics) {
    directionTypes.push(
      elementNode("dynamics", undefined, [
        elementNode(direction.dynamics),
      ])
    );
  }
  if (direction.wedge) {
    directionTypes.push(
      elementNode("wedge", {
        type: direction.wedge.type,
        ...(direction.wedge.number !== undefined
          ? { number: direction.wedge.number }
          : {}),
      })
    );
  }
  if (direction.pedal) {
    directionTypes.push(
      elementNode("pedal", {
        type: direction.pedal.type,
        ...(direction.pedal.line ? { line: "yes" } : {}),
      })
    );
  }
  if (direction.ottava) {
    directionTypes.push(
      elementNode("octave-shift", { type: direction.ottava.type, size: 8 })
    );
  }
  const children: XmlNode[] = [elementNode("direction-type", undefined, directionTypes)];
  if (direction.soundTempo !== undefined) {
    children.push(
      elementNode("sound", { tempo: direction.soundTempo })
    );
  }
  return elementNode(
    "direction",
    direction.placement ? { placement: direction.placement } : undefined,
    children
  );
}

function measureNode(measure: MusicXmlMeasureProjection): XmlNode {
  const children: XmlNode[] = [];
  if (measure.attributes) children.push(attributesNode(measure.attributes));
  if (measure.directions?.length) {
    for (const direction of measure.directions) {
      children.push(directionNode(direction));
    }
  }
  if (measure.notes?.length) {
    for (const note of measure.notes) {
      children.push(noteNode(note));
    }
  }
  if (measure.barlines?.length) {
    for (const barline of measure.barlines) {
      children.push(
        elementNode(
          "barline",
          { location: barline.location },
          barline.barStyle
            ? [elementNode("bar-style", undefined, [textNode(barline.barStyle)])]
            : undefined
        )
      );
    }
  }
  const attrs: Record<string, string | number> = { number: measure.number };
  if (measure.implicit) attrs.implicit = "yes";
  if (measure.width !== undefined) attrs.width = measure.width;
  return elementNode("measure", attrs, children);
}

function scorePartNode(part: MusicXmlScorePartProjection): XmlNode {
  const children: XmlNode[] = [
    elementNode("part-name", undefined, [textNode(part.partName)]),
  ];
  if (part.partAbbreviation) {
    children.push(
      elementNode("part-abbreviation", undefined, [
        textNode(part.partAbbreviation),
      ])
    );
  }
  for (const instrument of part.scoreInstruments) {
    children.push(
      elementNode("score-instrument", { id: instrument.id }, [
        elementNode("instrument-name", undefined, [
          textNode(instrument.instrumentName),
        ]),
      ])
    );
  }
  for (const midi of part.midiInstruments) {
    children.push(
      elementNode("midi-instrument", { id: midi.id }, [
        ...(midi.name
          ? [elementNode("midi-name", undefined, [textNode(midi.name)])]
          : []),
      ])
    );
  }
  if (part.transpose) {
    children.push(
      elementNode("transpose", undefined, [
        ...(part.transpose.diatonic !== undefined
          ? [
              elementNode("diatonic", undefined, [
                textNode(String(part.transpose.diatonic)),
              ]),
            ]
          : []),
        elementNode("chromatic", undefined, [
          textNode(String(part.transpose.chromatic)),
        ]),
        ...(part.transpose.octaveChange !== undefined
          ? [
              elementNode("octave-change", undefined, [
                textNode(String(part.transpose.octaveChange)),
              ]),
            ]
          : []),
      ])
    );
  }
  return elementNode("score-part", { id: part.id }, children);
}

function partNode(part: MusicXmlPartProjection): XmlNode {
  return elementNode(
    "part",
    { id: part.id },
    part.measures.map((measure) => measureNode(measure))
  );
}

export function projectionToXmlNode(projection: MusicXmlExportProjection): XmlNode {
  const children: XmlNode[] = [];
  const workChildren: XmlNode[] = [];
  if (projection.work.workTitle) {
    workChildren.push(
      elementNode("work-title", undefined, [
        textNode(projection.work.workTitle),
      ])
    );
  }
  if (projection.work.movementTitle) {
    workChildren.push(
      elementNode("movement-title", undefined, [
        textNode(projection.work.movementTitle),
      ])
    );
  }
  if (projection.work.movementNumber) {
    workChildren.push(
      elementNode("movement-number", undefined, [
        textNode(projection.work.movementNumber),
      ])
    );
  }
  if (workChildren.length) {
    children.push(elementNode("work", undefined, workChildren));
  }
  const identificationChildren: XmlNode[] = [];
  if (projection.identification.title) {
    identificationChildren.push(
      elementNode("title", undefined, [textNode(projection.identification.title)])
    );
  }
  if (projection.identification.composer) {
    identificationChildren.push(
      elementNode("creator", { type: "composer" }, [
        textNode(projection.identification.composer),
      ])
    );
  }
  if (projection.identification.arranger) {
    identificationChildren.push(
      elementNode("creator", { type: "arranger" }, [
        textNode(projection.identification.arranger),
      ])
    );
  }
  if (projection.identification.lyricist) {
    identificationChildren.push(
      elementNode("creator", { type: "lyricist" }, [
        textNode(projection.identification.lyricist),
      ])
    );
  }
  if (projection.identification.rights) {
    identificationChildren.push(
      elementNode("rights", undefined, [
        textNode(projection.identification.rights),
      ])
    );
  }
  if (
    projection.identification.encodingDescription ||
    projection.identification.encodingSoftware ||
    projection.identification.encodingDate
  ) {
    const encodingChildren: XmlNode[] = [];
    if (projection.identification.encodingDescription) {
      encodingChildren.push(
        elementNode("encoding-description", undefined, [
          textNode(projection.identification.encodingDescription),
        ])
      );
    }
    if (projection.identification.encodingSoftware) {
      encodingChildren.push(
        elementNode("software", undefined, [
          textNode(projection.identification.encodingSoftware),
        ])
      );
    }
    if (projection.identification.encodingDate) {
      encodingChildren.push(
        elementNode("encoding-date", undefined, [
          textNode(projection.identification.encodingDate),
        ])
      );
    }
    identificationChildren.push(
      elementNode("encoding", undefined, encodingChildren)
    );
  }
  if (identificationChildren.length) {
    children.push(elementNode("identification", undefined, identificationChildren));
  }
  children.push(
    elementNode(
      "part-list",
      undefined,
      projection.partList.map((part) => scorePartNode(part))
    )
  );
  for (const part of projection.parts) {
    children.push(partNode(part));
  }
  return elementNode(MUSICXML_DOCTYPE, { version: projection.version }, children);
}

export async function serializeMusicXml(
  projection: MusicXmlExportProjection,
  context: ExportSerializationContext
): Promise<ExportSerializedArtifact> {
  try {
    const xml = serializeXmlDocument(projectionToXmlNode(projection));
    validateMusicXmlOutput(xml);
    const filenameHint =
      context.request.destination.kind === "browserDownload"
        ? context.request.destination.filenameHint
        : `${context.snapshot.metadata.title || "score"}${MUSICXML_FILE_EXTENSION}`;
    const encoder = new TextEncoder();
    return {
      format: "musicxml",
      mimeType: MUSICXML_MIME_TYPE,
      bytes: encoder.encode(xml),
      filenameHint,
    };
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "MusicXML serialization failed"
    );
  }
}

export const musicXmlExportSerializer = {
  serialize: serializeMusicXml,
};

export function serializeMusicXmlString(
  projection: MusicXmlExportProjection
): string {
  return serializeXmlDocument(projectionToXmlNode(projection));
}
