/** Loads and validates everything under content/. An invalid file fails the build. */
import config from '../../cms.config.json';
import { blocks } from './registry';
import { fileSlug, routeFromSlug, SLUG_PATTERN } from './routes.ts';
import type { FooterContent, GlobalSeo, HeaderContent, Page, RouteInfo, Seo, SiteInfo, Theme } from './types.ts';
import { formatIssues, validateElements, validateGlobalSeo, validatePage, validateSeo, type Issue } from './validate.ts';

type Files = Record<string, unknown>;

const pageFiles: Files = import.meta.glob('/content/pages/*.json', { eager: true, import: 'default' });
const seoFiles: Files = import.meta.glob('/content/seo/*.json', { eager: true, import: 'default' });
const globalFiles: Files = import.meta.glob('/content/globals/*.json', { eager: true, import: 'default' });

const rel = (file: string) => file.replace(/^\//, '');

function assertValid(issues: Issue[]) {
  if (issues.length) throw new Error(`Invalid content:\n${formatIssues(issues)}`);
}

const defs = Object.fromEntries(Object.entries(blocks).map(([type, block]) => [type, block.def]));

for (const [file, page] of Object.entries(pageFiles)) {
  assertValid(validatePage(rel(file), page, defs));
  if (!SLUG_PATTERN.test(fileSlug(file))) throw new Error(`Invalid page file name: ${rel(file)}`);
}
for (const [file, seo] of Object.entries(seoFiles)) assertValid(validateSeo(rel(file), seo));

function global<T>(name: string): T {
  const data = globalFiles[`/content/globals/${name}.json`];
  if (data === undefined) throw new Error(`Missing content/globals/${name}.json`);
  assertValid(validateElements((data as { elements?: unknown }).elements, `content/globals/${name}.json`));
  return data as T;
}

export const site = global<SiteInfo>('site');
export const header = global<HeaderContent>('header');
export const footer = global<FooterContent>('footer');
export const theme = global<Theme>('theme');
export const globalSeo = global<GlobalSeo>('seo');
assertValid(validateGlobalSeo('content/globals/seo.json', globalSeo));

export const siteConfig = config;

export const pages: { slug: string; route: string; file: string; page: Page }[] = Object.entries(pageFiles).map(
  ([file, page]) => ({
    slug: fileSlug(file),
    route: routeFromSlug(fileSlug(file)),
    file: rel(file),
    page: page as Page,
  }),
);

export const pageByRoute = (route: string) => pages.find((p) => p.route === route);

export const seoFilePath = (slug: string) => `content/seo/${slug}.json`;

export const seoFor = (slug: string): Seo => (seoFiles[`/${seoFilePath(slug)}`] as Seo | undefined) ?? {};

/** Developer-written pages (src/pages), without the block route, 404 and CMS internals. */
const codePages = Object.keys(import.meta.glob('/src/pages/**/*.astro'))
  .map(rel)
  .filter((file) => !/\[|\/_|\/404\.astro$/.test(file));

export function routes(): RouteInfo[] {
  const entry = (route: string, kind: RouteInfo['kind'], file: string): RouteInfo => ({
    route,
    kind,
    file,
    seoFile: seoFilePath(route === '/' ? 'home' : route.slice(1).replaceAll('/', '--')),
  });
  return [
    ...pages.map((p) => entry(p.route, 'blocks', p.file)),
    ...codePages.map((file) => {
      const path = file.replace(/^src\/pages/, '').replace(/\.astro$/, '').replace(/\/index$/, '');
      return entry(path || '/', 'code', file);
    }),
  ].sort((a, b) => a.route.localeCompare(b.route));
}
