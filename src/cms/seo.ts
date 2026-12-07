/** SEO of one route: globals/seo.json + content/seo/<slug>.json + automatic defaults + head[]. */
import { globalSeo, pageByRoute, seoFilePath, seoFor, siteConfig } from './content';
import { normalizeRoute, slugFromRoute } from './routes.ts';
import { mergeSeo, type SeoResult } from './seo-merge.ts';

const warned = new Set<string>();

export interface ResolveOptions {
  title?: string;
  noindex?: boolean;
}

export function resolve(pathname: string, options: ResolveOptions = {}): SeoResult {
  const route = normalizeRoute(pathname);
  const slug = slugFromRoute(route);
  const result = mergeSeo({
    route,
    siteUrl: import.meta.env.SITE || siteConfig.siteUrl,
    global: globalSeo,
    page: seoFor(slug),
    fallbackTitle: options.title ?? pageByRoute(route)?.page.title,
    noindex: options.noindex,
    seoFile: seoFilePath(slug),
  });
  for (const warning of result.warnings) {
    if (!warned.has(warning)) console.warn(`[seo] ${warning}`);
    warned.add(warning);
  }
  return result;
}
