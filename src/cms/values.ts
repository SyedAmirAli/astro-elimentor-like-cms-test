/** Field value -> HTML attributes. Shared by the build helpers and the edit runtime. */
import type { BindingKind, ImageValue, LinkValue } from './types.ts';

/** null = the attribute is not set */
export type AttrMap = Record<string, string | null>;

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

export function safeUrl(url: unknown): string | null {
  const value = str(url);
  if (value === null) return null;
  const compact = value.replace(/[\u0000- ]/g, '').toLowerCase();
  return /^(javascript|vbscript|data:text\/html)/.test(compact) ? '#' : value;
}

/** `target=_blank` without an explicit rel gets `noopener noreferrer`. */
export function blankRel(target: string | null | undefined, rel: string | null): string | null {
  return target === '_blank' && !rel ? 'noopener noreferrer' : rel;
}

export function linkAttrs(value: LinkValue | null | undefined): AttrMap {
  const v = value ?? {};
  const target = str(v.target);
  return { href: safeUrl(v.href), target, rel: blankRel(target, str(v.rel)), title: str(v.title) };
}

export function imageAttrs(value: ImageValue | null | undefined): AttrMap {
  const v = value ?? {};
  return {
    src: safeUrl(v.src),
    alt: v.alt ?? '',
    title: str(v.title),
    width: str(v.width),
    height: str(v.height),
    loading: v.loading ?? 'lazy',
  };
}

/** Empty values are rendered anyway, with `hidden`, so the editor can fill them live. */
export function isEmptyValue(kind: BindingKind, value: unknown): boolean {
  if (value === null || value === undefined || value === '') return true;
  if (kind === 'link') return !(value as LinkValue).href || !(value as LinkValue).text;
  if (kind === 'image') return !(value as ImageValue).src;
  if (kind === 'richtext') return String(value).replace(/<[^>]*>/g, '').trim() === '';
  return false;
}

const BLOCKED_ATTRS = /^(on|data-cms)|^(style|srcdoc|hidden)$/i;

/** Extra attributes from `elements[path].attrs`: any attribute except event handlers, inline CSS and CMS internals. */
export function extraAttrs(attrs: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawName, value] of Object.entries(attrs ?? {})) {
    const name = rawName.toLowerCase();
    if (!/^[a-z_:][-a-z0-9_:.]*$/.test(name) || BLOCKED_ATTRS.test(name)) continue;
    if (value === null || value === undefined || value === false) continue;
    const text = value === true ? '' : String(value);
    out[name] = ['href', 'src', 'action', 'formaction', 'xlink:href'].includes(name) ? (safeUrl(text) ?? '') : text;
  }
  return out;
}

export function getPath(source: unknown, path: string): unknown {
  let node = source;
  for (const key of path.split('.')) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}
