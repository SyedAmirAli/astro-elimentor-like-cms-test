/**
 * Pure SEO resolution. Precedence: explicit key-value > head[] entry > auto default.
 * Between head[] arrays, a page entry beats a site-wide entry with the same identity.
 */
import { parseHeadEntry, tagIdentity } from './head-tags.ts';
import type { GlobalSeo, Seo } from './types.ts';

export type HeadEntry =
  | { kind: 'title'; text: string }
  | { kind: 'meta'; attrs: Record<string, string> }
  | { kind: 'link'; attrs: Record<string, string> }
  | { kind: 'raw'; html: string }
  | { kind: 'jsonld'; json: string };

export interface SeoInput {
  route: string;
  siteUrl: string;
  global: GlobalSeo;
  page: Seo;
  /** used when the page has no SEO title */
  fallbackTitle?: string | null;
  /** default for pages that should not be indexed (404, internal pages) */
  noindex?: boolean;
  seoFile?: string;
}

export interface SeoResult {
  entries: HeadEntry[];
  warnings: string[];
  indexable: boolean;
}

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

export function absoluteUrl(url: string, siteUrl: string): string {
  try {
    return new URL(url, `${siteUrl.replace(/\/+$/, '')}/`).href;
  } catch {
    return url;
  }
}

export const jsonLd = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c');

export function mergeSeo(input: SeoInput): SeoResult {
  const { route, siteUrl, global, page } = input;
  const warnings: string[] = [];
  const where = input.seoFile ?? route;

  interface Raw {
    html: string;
    identity: string | null;
    from: string;
  }
  const parseList = (list: string[] | null | undefined, from: string): Raw[] =>
    (list ?? []).flatMap((html, index) => {
      const parsed = parseHeadEntry(html);
      if (typeof parsed === 'string') throw new Error(`${from}: head[${index}]: ${parsed}`);
      return [{ html: html.trim(), identity: tagIdentity(parsed), from: `${from} head[${index}]` }];
    });

  const pageHead = parseList(page.head, where);
  const pageIds = new Set(pageHead.map((r) => r.identity).filter(Boolean));
  const siteHead = parseList(global.head, 'content/globals/seo.json').filter((r) => {
    if (!r.identity || !pageIds.has(r.identity)) return true;
    warnings.push(`${r.from} dropped on ${route}: the page head[] sets ${r.identity}`);
    return false;
  });
  let raw = [...siteHead, ...pageHead];
  const rawIds = new Set(raw.map((r) => r.identity));

  const explicitIds = new Set<string>();
  const generated: HeadEntry[] = [];

  /** Adds a generated tag unless a head[] entry overrides an automatic value. */
  const add = (identity: string, entry: HeadEntry, explicit: boolean) => {
    if (explicit) explicitIds.add(identity);
    else if (rawIds.has(identity)) return;
    generated.push(entry);
  };
  const name = (key: string, content: string | null | undefined, explicit: boolean) => {
    if (filled(content)) add(`meta:name=${key}`, { kind: 'meta', attrs: { name: key, content } }, explicit);
  };
  const property = (key: string, content: string | null | undefined, explicit: boolean) => {
    if (filled(content)) add(`meta:property=${key}`, { kind: 'meta', attrs: { property: key, content } }, explicit);
  };

  add('meta:charset', { kind: 'meta', attrs: { charset: 'utf-8' } }, false);
  name('viewport', 'width=device-width, initial-scale=1', false);

  const plainTitle = [page.title, input.fallbackTitle, global.siteName].find(filled) ?? '';
  const title =
    plainTitle === global.siteName || !filled(global.titleTemplate)
      ? plainTitle
      : global.titleTemplate.replace('%s', () => plainTitle);
  generated.push({ kind: 'title', text: title });

  const description = filled(page.description) ? page.description : null;
  name('description', description, true);

  const autoCanonical = absoluteUrl(route === '/' ? '/' : route, siteUrl);
  const canonical = filled(page.canonical) ? absoluteUrl(page.canonical, siteUrl) : autoCanonical;
  add('link:canonical', { kind: 'link', attrs: { rel: 'canonical', href: canonical } }, filled(page.canonical));

  const index = page.robots?.index ?? !input.noindex;
  const follow = page.robots?.follow ?? true;
  name('robots', `${index ? 'index' : 'noindex'}, ${follow ? 'follow' : 'nofollow'}`, Boolean(page.robots));

  add('link:icon', { kind: 'link', attrs: { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' } }, false);

  const image = filled(page.image) ? page.image : filled(global.defaultImage) ? global.defaultImage : null;
  const imageUrl = image ? absoluteUrl(image, siteUrl) : null;
  const imageAlt = filled(page.imageAlt) ? page.imageAlt : filled(page.image) ? null : global.defaultImageAlt;

  const og = page.og ?? {};
  property('og:title', filled(og.title) ? og.title : plainTitle, filled(og.title));
  property('og:description', filled(og.description) ? og.description : description, filled(og.description));
  property('og:type', filled(og.type) ? og.type : 'website', filled(og.type));
  // og:url follows whichever canonical ends up in the document.
  property('og:url', canonicalFrom(raw) && !filled(page.canonical) ? canonicalFrom(raw) : canonical, false);
  property('og:image', imageUrl, filled(page.image));
  property('og:image:alt', imageUrl ? imageAlt : null, filled(page.imageAlt));
  property('og:site_name', global.siteName, false);
  property('og:locale', global.locale, false);

  const twitter = page.twitter ?? {};
  name('twitter:card', filled(twitter.card) ? twitter.card : imageUrl ? 'summary_large_image' : 'summary', filled(twitter.card));
  name('twitter:site', global.twitterSite, false);
  name('twitter:title', filled(twitter.title) ? twitter.title : plainTitle, filled(twitter.title));
  name('twitter:description', filled(twitter.description) ? twitter.description : description, filled(twitter.description));
  name('twitter:image', imageUrl, filled(page.image));
  name('twitter:image:alt', imageUrl ? imageAlt : null, filled(page.imageAlt));

  raw = raw.filter((r) => {
    if (!r.identity || !explicitIds.has(r.identity)) return true;
    warnings.push(`${r.from} dropped: ${r.identity} is already set by a key-value field in ${where}`);
    return false;
  });

  const schemas = [
    { value: global.schema, from: 'content/globals/seo.json' },
    { value: page.schema, from: where },
  ].flatMap(({ value, from }) => {
    if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) return [];
    if (missingContext(value)) warnings.push(`${from}: schema has no "@context" (add "https://schema.org")`);
    return [{ kind: 'jsonld', json: jsonLd(value) } satisfies HeadEntry];
  });

  return {
    entries: [...generated, ...raw.map((r): HeadEntry => ({ kind: 'raw', html: r.html })), ...schemas],
    warnings,
    indexable: index,
  };
}

function canonicalFrom(raw: { html: string; identity: string | null }[]): string | null {
  const entry = raw.findLast((r) => r.identity === 'link:canonical');
  if (!entry) return null;
  const parsed = parseHeadEntry(entry.html);
  return typeof parsed === 'string' ? null : (parsed.attrs.href ?? null);
}

export function missingContext(schema: unknown): boolean {
  const list = Array.isArray(schema) ? schema : [schema];
  return list.some((item) => item !== null && typeof item === 'object' && !('@context' in item));
}
