/**
 * Phase 7.8 — Minimal MusicXML subset parser for exported round-trip validation.
 */

export type ParsedMusicXmlNote = {
  readonly duration: number;
  readonly voice?: number;
  readonly staff?: number;
  readonly rest?: boolean;
  readonly chord?: boolean;
  readonly pitch?: { readonly step: string; readonly alter?: number; readonly octave: number };
  readonly ties: readonly ("start" | "stop")[];
  readonly slurs: readonly ("start" | "stop" | "continue")[];
  readonly hasTuplet: boolean;
};

export type ParsedMusicXmlMeasure = {
  readonly number: string;
  readonly divisions?: number;
  readonly keyFifths?: number;
  readonly timeBeats?: number;
  readonly timeBeatType?: number;
  readonly transposeChromatic?: number;
  readonly notes: readonly ParsedMusicXmlNote[];
};

export type ParsedMusicXmlPart = {
  readonly id: string;
  readonly measures: readonly ParsedMusicXmlMeasure[];
};

export type ParsedMusicXmlSubset = {
  readonly version: string;
  readonly partListIds: readonly string[];
  readonly parts: readonly ParsedMusicXmlPart[];
};

function extractTagBlocks(xml: string, tag: string): string[] {
  const blocks: string[] = [];
  const openTag = new RegExp(`<${tag}(?=\\s|>|/)`, "gi");
  let match: RegExpExecArray | null;
  while ((match = openTag.exec(xml)) !== null) {
    const start = match.index;
    const slice = xml.slice(start);
    const selfClose = slice.match(new RegExp(`^<${tag}[^>]*/>`, "i"));
    if (selfClose) {
      blocks.push(selfClose[0]);
      openTag.lastIndex = start + selfClose[0].length;
      continue;
    }
    const close = xml.indexOf(`</${tag}>`, start);
    if (close < 0) break;
    blocks.push(xml.slice(start, close + `</${tag}>`.length));
    openTag.lastIndex = close + `</${tag}>`.length;
  }
  return blocks;
}

function attributeValue(block: string, name: string): string | undefined {
  const match = block.match(new RegExp(`\\b${name}="([^"]*)"`, "i"));
  return match?.[1];
}

function textContent(block: string, tag: string): string | undefined {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match?.[1]?.trim();
}

function numericContent(block: string, tag: string): number | undefined {
  const value = textContent(block, tag);
  if (value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parsePitch(block: string): ParsedMusicXmlNote["pitch"] | undefined {
  const pitchBlock = block.match(/<pitch>[\s\S]*?<\/pitch>/i)?.[0];
  if (!pitchBlock) return undefined;
  const step = textContent(pitchBlock, "step");
  const octave = numericContent(pitchBlock, "octave");
  if (!step || octave === undefined) return undefined;
  return {
    step,
    alter: numericContent(pitchBlock, "alter"),
    octave,
  };
}

function parseNote(block: string): ParsedMusicXmlNote {
  const ties = [
    ...new Set(
      [
        ...block.matchAll(/<tie\s+type="(start|stop)"/gi),
        ...block.matchAll(/<tied\s+type="(start|stop)"/gi),
      ].map((match) => match[1] as "start" | "stop")
    ),
  ];
  const slurs = [
    ...new Set(
      [...block.matchAll(/<slur\s+type="(start|stop|continue)"/gi)].map(
        (match) => match[1] as "start" | "stop" | "continue"
      )
    ),
  ];
  return Object.freeze({
    duration: numericContent(block, "duration") ?? 0,
    voice: numericContent(block, "voice"),
    staff: numericContent(block, "staff"),
    rest: /<rest\b/i.test(block),
    chord: /<chord\b/i.test(block),
    pitch: parsePitch(block),
    ties: Object.freeze(ties),
    slurs: Object.freeze(slurs),
    hasTuplet: /<time-modification>/i.test(block),
  });
}

function parseMeasure(block: string): ParsedMusicXmlMeasure {
  const number = attributeValue(block, "number") ?? "";
  const attributes = block.match(/<attributes>[\s\S]*?<\/attributes>/i)?.[0] ?? "";
  const noteBlocks = extractTagBlocks(block, "note");
  return Object.freeze({
    number,
    divisions: numericContent(attributes, "divisions"),
    keyFifths: numericContent(attributes, "fifths"),
    timeBeats: numericContent(attributes, "beats"),
    timeBeatType: numericContent(attributes, "beat-type"),
    transposeChromatic: numericContent(attributes, "chromatic"),
    notes: Object.freeze(noteBlocks.map(parseNote)),
  });
}

function parsePart(block: string): ParsedMusicXmlPart {
  const id = attributeValue(block, "id") ?? "";
  return Object.freeze({
    id,
    measures: Object.freeze(extractTagBlocks(block, "measure").map(parseMeasure)),
  });
}

export function parseMusicXmlSubset(xml: string): ParsedMusicXmlSubset {
  const version =
    xml.match(/<score-partwise[^>]*\bversion="([^"]+)"/i)?.[1] ?? "";
  const partListIds = [
    ...xml.matchAll(/<score-part\b[^>]*\bid="([^"]+)"/gi),
  ].map((match) => match[1]!);
  const parts = extractTagBlocks(xml, "part").map(parsePart);
  return Object.freeze({
    version,
    partListIds: Object.freeze([...new Set(partListIds)]),
    parts: Object.freeze(parts),
  });
}

export function parseMusicXmlSubsetBytes(bytes: Uint8Array): ParsedMusicXmlSubset {
  return parseMusicXmlSubset(new TextDecoder().decode(bytes));
}
