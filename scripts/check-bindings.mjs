/**
 * Post-build check: every data-cms path in dist/ must resolve in its source JSON
 * (or, for a section, be a declared field of its block that is simply empty).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import { getPath } from '../src/cms/values.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const KINDS = ['text', 'richtext', 'link', 'image'];
const errors = [];
const cache = new Map();

const json = (file) => {
  if (!cache.has(file)) {
    cache.set(file, existsSync(join(root, file)) ? JSON.parse(readFileSync(join(root, file), 'utf8')) : undefined);
  }
  return cache.get(file);
};

const htmlFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === '_cms' || e.name === '_astro' ? [] : htmlFiles(path);
    return e.name.endsWith('.html') ? [path] : [];
  });

function closest(element, attribute) {
  for (let node = element; node; node = node.parentNode) {
    const value = node.getAttribute?.(attribute);
    if (value !== undefined) return value;
  }
  return undefined;
}

const inTemplate = (element) => {
  for (let node = element; node; node = node.parentNode) if (node.rawTagName?.toLowerCase() === 'template') return true;
  return false;
};

/** An omitted optional field is fine when the block declares it and its list items exist. */
function declared(fields, segments, value) {
  const [name, ...rest] = segments;
  const field = fields.find((f) => f.name === name);
  if (!field) return false;
  if (!rest.length) return true;
  if (field.type === 'group') return declared(field.fields, rest, value?.[name]);
  if (field.type === 'list') {
    const [index, ...inner] = rest;
    const item = value?.[name]?.[Number(index)];
    return item !== undefined && (!inner.length || declared(field.item, inner, item));
  }
  return false;
}

let count = 0;
for (const page of htmlFiles(dist)) {
  const name = page.slice(dist.length);
  const document = parse(readFileSync(page, 'utf8'));
  for (const element of document.querySelectorAll('[data-cms], [data-cms-list], [data-cms-prop]')) {
    if (inTemplate(element)) continue;
    for (const attribute of ['data-cms', 'data-cms-list', 'data-cms-prop']) {
      const path = element.getAttribute(attribute);
      if (path === undefined) continue;
      count++;
      const report = (message) => errors.push(`${name}: ${attribute}="${path}": ${message}`);
      const file = closest(element, 'data-cms-file');
      if (!file) {
        report('no data-cms-file ancestor');
        continue;
      }
      const source = json(file);
      if (!source) {
        report(`${file} does not exist`);
        continue;
      }
      if (attribute === 'data-cms' && !KINDS.includes(element.getAttribute('data-cms-kind'))) report('missing or unknown data-cms-kind');

      const sectionId = closest(element, 'data-cms-section');
      if (sectionId === undefined) {
        if (getPath(source, path) === undefined) report(`not found in ${file}`);
        continue;
      }
      const section = source.sections?.find((s) => s.id === sectionId);
      if (!section) {
        report(`section ${sectionId} is not in ${file}`);
        continue;
      }
      if (getPath(section, path) !== undefined) continue;
      const def = json(`src/blocks/${section.type}/block.json`);
      const [head, ...segments] = path.split('.');
      if (head !== 'props' || !def || !declared(def.fields, segments, section.props)) {
        report(`not found in ${file} section ${sectionId}`);
      }
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\ncheck-bindings failed: ${errors.length} unresolved binding(s)`);
  process.exit(1);
}
console.log(`check-bindings passed (${count} bindings resolved)`);
