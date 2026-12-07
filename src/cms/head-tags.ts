/** Parsing of raw `head[]` entries: each must be exactly one allowed element. */
import { parse, HTMLElement, TextNode } from 'node-html-parser';

export const HEAD_ELEMENTS = ['meta', 'link', 'script', 'style', 'noscript'];

export interface HeadTag {
  tag: string;
  attrs: Record<string, string>;
}

export function parseHeadEntry(entry: unknown): HeadTag | string {
  if (typeof entry !== 'string' || !entry.trim()) return 'must be a non-empty string';
  const source = entry.trim();
  const root = parse(source, { comment: false });
  const nodes = root.childNodes.filter((n) => !(n instanceof TextNode && !n.rawText.trim()));
  const [node] = nodes;
  if (nodes.length !== 1 || !(node instanceof HTMLElement)) return 'must be exactly one element';
  const tag = node.rawTagName.toLowerCase();
  if (!HEAD_ELEMENTS.includes(tag)) return `<${tag}> is not allowed (use ${HEAD_ELEMENTS.join(', ')})`;
  if (!source.startsWith('<') || !source.endsWith('>')) return 'must be one complete tag';
  if (['script', 'style', 'noscript'].includes(tag) && !new RegExp(`</${tag}\\s*>$`, 'i').test(source)) {
    return `<${tag}> is not closed`;
  }
  const attrs: Record<string, string> = {};
  for (const [name, value] of Object.entries(node.attributes)) attrs[name.toLowerCase()] = value;
  return { tag, attrs };
}

/** Key used for deduplication; null = never deduplicated. */
export function tagIdentity({ tag, attrs }: HeadTag): string | null {
  if (tag === 'meta') {
    if (attrs.name) return `meta:name=${attrs.name.toLowerCase()}`;
    if (attrs.property) return `meta:property=${attrs.property.toLowerCase()}`;
  }
  if (tag === 'link') {
    const rel = (attrs.rel ?? '').toLowerCase();
    if (rel === 'canonical') return 'link:canonical';
    if (rel === 'alternate' && attrs.hreflang) return `link:alternate:${attrs.hreflang.toLowerCase()}`;
    if (rel === 'icon' || rel === 'shortcut icon') return 'link:icon';
  }
  return null;
}
