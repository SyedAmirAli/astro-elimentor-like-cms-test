import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const env = { ...loadEnv(process.env.NODE_ENV ?? 'production', fileURLToPath(new URL('.', import.meta.url)), 'PUBLIC_'), ...process.env };
const site = env.PUBLIC_SITE_URL || read('./cms.config.json').siteUrl;

/** Routes whose SEO file says robots.index = false stay out of the sitemap. */
const noindex = new Set(
  readdirSync(new URL('./content/seo', import.meta.url))
    .filter((name) => name.endsWith('.json') && read(`./content/seo/${name}`).robots?.index === false)
    .map((name) => name.replace(/\.json$/, ''))
    .map((slug) => (slug === 'home' ? '/' : `/${slug.replaceAll('--', '/')}`)),
);

const route = (url) => new URL(url).pathname.replace(/\/+$/, '') || '/';

/** Astro skips src/pages/_* on its own, so the CMS endpoints are injected. */
const cmsRoutes = {
  name: 'cms-routes',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      injectRoute({ pattern: '/_cms/blocks', entrypoint: './src/pages/_cms/blocks.astro', prerender: true });
      injectRoute({ pattern: '/_cms/manifest.json', entrypoint: './src/pages/_cms/manifest.json.ts', prerender: true });
    },
  },
};

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'directory' },
  integrations: [
    cmsRoutes,
    sitemap({
      filter: (url) => {
        const path = route(url);
        return !path.startsWith('/_cms') && path !== '/404' && !noindex.has(path);
      },
    }),
  ],
  vite: { plugins: [tailwindcss()] },
  devToolbar: { enabled: false },
});
