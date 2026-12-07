import type { APIRoute } from 'astro';
import { routes, siteConfig } from '../../cms/content';
import { blocks } from '../../cms/registry';

export const GET: APIRoute = () =>
  new Response(
    JSON.stringify({
      version: siteConfig.version,
      blocks: Object.values(blocks)
        .map((b) => b.def)
        .sort((a, b) => a.type.localeCompare(b.type)),
      routes: routes(),
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
