/**
 * Phase 7.2 — Deterministic, safe MusicXML string writer (no DOM).
 */

const XML_ESCAPE_RE = /[&<>"']/g;
const XML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

export function escapeXmlText(value: string): string {
  return value.replace(XML_ESCAPE_RE, (ch) => XML_ESCAPE_MAP[ch] ?? ch);
}

export function escapeXmlAttr(value: string): string {
  return escapeXmlText(value);
}

export type XmlAttrMap = Readonly<Record<string, string | number | boolean>>;

function sortedAttrEntries(attrs: XmlAttrMap): [string, string][] {
  return Object.keys(attrs)
    .sort((a, b) => a.localeCompare(b))
    .map((key) => [key, String(attrs[key])]);
}

function openTag(
  name: string,
  attrs?: XmlAttrMap,
  selfClosing = false
): string {
  if (!attrs || Object.keys(attrs).length === 0) {
    return selfClosing ? `<${name}/>` : `<${name}>`;
  }
  const attrText = sortedAttrEntries(attrs)
    .map(([k, v]) => ` ${k}="${escapeXmlAttr(v)}"`)
    .join("");
  return selfClosing ? `<${name}${attrText}/>` : `<${name}${attrText}>`;
}

export type XmlNode =
  | { readonly kind: "text"; readonly value: string }
  | {
      readonly kind: "element";
      readonly name: string;
      readonly attrs?: XmlAttrMap;
      readonly children?: readonly XmlNode[];
    };

export function textNode(value: string): XmlNode {
  return { kind: "text", value };
}

export function elementNode(
  name: string,
  attrs?: XmlAttrMap,
  children?: readonly XmlNode[]
): XmlNode {
  return { kind: "element", name, attrs, children };
}

export function serializeXmlNode(node: XmlNode, indent = 0): string {
  const pad = "  ".repeat(indent);
  if (node.kind === "text") {
    return `${pad}${escapeXmlText(node.value)}`;
  }
  const children = node.children ?? [];
  if (children.length === 0) {
    return `${pad}${openTag(node.name, node.attrs, true)}`;
  }
  const inner = children
    .map((child) => serializeXmlNode(child, indent + 1))
    .join("\n");
  return `${pad}${openTag(node.name, node.attrs)}\n${inner}\n${pad}${`</${node.name}>`}`;
}

export function serializeXmlDocument(
  root: XmlNode,
  options: { includeDeclaration?: boolean } = {}
): string {
  const includeDeclaration = options.includeDeclaration ?? true;
  const body = serializeXmlNode(root, 0);
  if (!includeDeclaration) return body;
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
}
