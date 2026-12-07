/**
 * Rule checker for this repository (see AGENTS.md). No build needed.
 *   npm run cms:check            check this project
 *   node scripts/cms-check.mjs --root <dir>
 * Exits 1 when there are errors.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// TypeScript sources shared with the build (Node strips the types).
import { routeFromSlug, SLUG_PATTERN } from '../src/cms/routes.ts';
import { mergeSeo } from '../src/cms/seo-merge.ts';
import { formatIssues, validateBlockDef, validateElements, validateGlobalSeo, validatePage, validateSeo } from '../src/cms/validate.ts';

const flag = process.argv.indexOf('--root');
const root = resolve(flag > -1 ? process.argv[flag + 1] : fileURLToPath(new URL('..', import.meta.url)));
const MAX_PUBLIC_BYTES = 500 * 1024;

const errors = [];
const warnings = [];
const fail = (file, message) => errors.push(`${file}: ${message}`);
const issues = (list) => errors.push(...(list.length ? formatIssues(list).split('\n') : []));

function walk(dir, filter = () => true) {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(path, filter);
    return filter(path) ? [path] : [];
  });
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(join(root, file), 'utf8'));
  } catch (error) {
    fail(file, existsSync(join(root, file)) ? `invalid JSON (${error.message})` : 'file is missing');
    return undefined;
  }
}

const jsonFiles = (dir) => walk(dir, (p) => p.endsWith('.json'));
const slugOf = (file) => file.split('/').pop().replace(/\.json$/, '');

/** Source without comments, so commented-out code does not count. */
const code = (file) =>
  readFileSync(join(root, file), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const config = readJson('cms.config.json');

// ---- blocks ----------------------------------------------------------------
const blocks = {};

function checkHelpers(file, source, fields) {
  const calls = [...source.matchAll(/\bcms\.(field|list|prop|value|text)\(\s*([`'"])((?:(?!\2).)*)\2(?:\s*,\s*['"](\w+)['"])?/g)].map(
    ([, helper, , path, kind]) => ({ helper, kind, path: path.replace(/\$\{[^}]*\}/g, '*').replace(/\.\d+(?=\.|$)/g, '.*') }),
  );
  const need = (path, test, hint) => {
    if (!calls.some((c) => c.path === path && test(c))) fail(file, `field "${path}" is not rendered through a helper: ${hint}`);
  };
  const visit = (list, prefix) => {
    for (const field of list) {
      const path = `${prefix}.${field.name}`;
      const shown = path.replaceAll('*', '${i}');
      if (['text', 'textarea', 'richtext', 'link', 'image'].includes(field.type)) {
        const kind = field.type === 'textarea' ? 'text' : field.type;
        need(path, (c) => c.helper === 'field' && c.kind === kind, `cms.field('${shown}', '${kind}')`);
      } else if (field.type === 'list') {
        need(path, (c) => c.helper === 'list', `cms.list('${shown}')`);
        visit(field.item, `${path}.*`);
      } else if (field.type === 'group') {
        visit(field.fields, path);
      } else {
        need(path, () => true, `cms.prop('${shown}') and cms.value('${shown}')`);
      }
    }
  };
  visit(fields, 'props');
}

const blockDir = join(root, 'src/blocks');
for (const entry of existsSync(blockDir) ? readdirSync(blockDir, { withFileTypes: true }) : []) {
  if (!entry.isDirectory()) continue;
  const defFile = `src/blocks/${entry.name}/block.json`;
  const component = `src/blocks/${entry.name}/Block.astro`;
  const def = readJson(defFile);
  if (def === undefined) continue;
  const found = validateBlockDef(defFile, entry.name, def);
  issues(found);
  // Register even when invalid, so pages using it are not reported as "unknown type".
  if (Array.isArray(def.fields) && Array.isArray(def.variants)) blocks[entry.name] = def;
  if (!existsSync(join(root, component))) fail(component, 'file is missing');
  else if (!found.length) checkHelpers(component, code(component), def.fields);
}

// ---- content ---------------------------------------------------------------
const routes = new Map();
const addRoute = (route, file) => {
  if (routes.has(route)) fail(file, `route "${route}" is already defined by ${routes.get(route)}`);
  else routes.set(route, file);
};

for (const file of jsonFiles('content/pages')) {
  if (!SLUG_PATTERN.test(slugOf(file))) fail(file, 'file name must be lowercase-with-dashes ("--" separates path segments)');
  const page = readJson(file);
  if (page !== undefined) issues(validatePage(file, page, blocks));
  addRoute(routeFromSlug(slugOf(file)), file);
}

const globals = {};
for (const name of ['site', 'header', 'footer', 'theme', 'seo']) globals[name] = readJson(`content/globals/${name}.json`);
for (const name of ['site', 'header', 'footer']) issues(validateElements(globals[name]?.elements, `content/globals/${name}.json`));
for (const file of jsonFiles('content/data')) issues(validateElements(readJson(file)?.elements, file));

let siteSeoValid = false;
if (globals.seo !== undefined) {
  const found = validateGlobalSeo('content/globals/seo.json', globals.seo);
  issues(found);
  siteSeoValid = !found.length;
}

const seoWarnings = new Set();
for (const file of jsonFiles('content/seo')) {
  const seo = readJson(file);
  if (seo === undefined) continue;
  const found = validateSeo(file, seo);
  issues(found);
  if (!found.length && siteSeoValid) {
    mergeSeo({ route: routeFromSlug(slugOf(file)), siteUrl: config?.siteUrl ?? 'https://example.com', global: globals.seo, page: seo, seoFile: file })
      .warnings.forEach((w) => seoWarnings.add(w));
  }
}
warnings.push(...seoWarnings);

// ---- .astro rules ----------------------------------------------------------
const LAYOUT = 'src/layouts/BaseLayout.astro';
const HEAD_WRITER = 'src/cms/SeoHead.astro';

for (const file of walk('src', (p) => p.endsWith('.astro'))) {
  if (file === HEAD_WRITER) continue;
  const source = code(file);
  const forbidden = [
    [/<title[\s/>]/i, '<title>'],
    [/<meta[\s/>]/i, '<meta>'],
    [/<link\b[^>]*rel\s*=\s*["'{]*canonical/i, '<link rel="canonical">'],
  ];
  for (const [pattern, name] of forbidden) {
    if (pattern.test(source)) fail(file, `${name} is not allowed here: use content/seo/*.json (only SeoHead writes head tags)`);
  }
  for (const [tag] of source.matchAll(/<link\b[^>]*>/gi)) {
    if (/canonical/i.test(tag)) continue;
    if (file !== LAYOUT || !/rel\s*=\s*["'](stylesheet|preload)["']/i.test(tag)) {
      fail(file, '<link> is only allowed as stylesheet/preload inside BaseLayout');
    }
  }
}

for (const file of walk('src/pages', (p) => p.endsWith('.astro'))) {
  const source = code(file);
  if (!/import\s+BaseLayout\s+from\s+['"][^'"]*layouts\/BaseLayout\.astro['"]/.test(source) || !/<BaseLayout[\s/>]/.test(source)) {
    fail(file, 'every page must render inside BaseLayout');
  }
  const path = file.replace(/^src\/pages/, '').replace(/\.astro$/, '').replace(/\/index$/, '') || '/';
  if (!/\[|\/_|^\/404$/.test(path)) addRoute(path, file);
}

// ---- public/ ---------------------------------------------------------------
for (const file of walk('public')) {
  const size = statSync(join(root, file)).size;
  if (size > MAX_PUBLIC_BYTES) fail(file, `${Math.round(size / 1024)} KB is over 500 KB: upload media to R2 and use its URL`);
}

// ---- report ----------------------------------------------------------------
for (const warning of warnings) console.warn(`warning  ${warning}`);
for (const error of errors) console.error(`error    ${error}`);
if (errors.length) {
  console.error(`\ncms:check failed: ${errors.length} error(s) in ${relative(process.cwd(), root) || '.'}`);
  process.exit(1);
}
console.log(`cms:check passed (${Object.keys(blocks).length} blocks, ${routes.size} routes, ${warnings.length} warning(s))`);
