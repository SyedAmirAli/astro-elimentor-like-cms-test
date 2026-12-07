/**
 * Content validation. Pure (no Vite features): used by the build (content.ts,
 * registry.ts) and by scripts/cms-check.mjs under Node's type stripping.
 */
import { parseHeadEntry } from './head-tags.ts';
import { ELEMENT_STYLE, SECTION_STYLE } from './style-map.ts';
import type { BlockDef, FieldDef } from './types.ts';

export interface Issue {
  file: string;
  path: string;
  message: string;
}

export const SECTION_ID = /^s_[a-z0-9]{6}$/;
export const FIELD_TYPES = ['text', 'textarea', 'richtext', 'number', 'boolean', 'select', 'link', 'image', 'list', 'group'];
const LINK_KEYS = ['text', 'href', 'target', 'rel', 'title'];
const IMAGE_KEYS = ['src', 'alt', 'title', 'width', 'height', 'loading'];

type Report = (path: string, message: string) => void;
type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v: unknown) =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

export const formatIssues = (issues: Issue[]) =>
  issues.map((i) => `${i.file}: ${i.path ? `${i.path}: ` : ''}${i.message}`).join('\n');

function collector(file: string): [Issue[], Report] {
  const issues: Issue[] = [];
  return [issues, (path, message) => issues.push({ file, path, message })];
}

function unknownKeys(value: Obj, allowed: string[], path: string, report: Report) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) report(path ? `${path}.${key}` : key, 'unknown key');
  }
}

function validateValues(values: unknown, fields: FieldDef[], path: string, report: Report) {
  if (!isObject(values)) return report(path, 'must be an object');
  unknownKeys(values, fields.map((f) => f.name), path, report);
  for (const field of fields) validateValue(values[field.name], field, `${path}.${field.name}`, report);
}

function validateValue(value: unknown, field: FieldDef, path: string, report: Report) {
  if (isEmpty(value)) {
    if (field.required) report(path, 'is required');
    return;
  }
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'richtext':
      if (typeof value !== 'string') report(path, 'must be a string');
      break;
    case 'number':
      if (typeof value !== 'number') report(path, 'must be a number');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') report(path, 'must be true or false');
      break;
    case 'select':
      if (!field.options?.some((o) => o.value === value)) report(path, `"${String(value)}" is not one of the options`);
      break;
    case 'link':
    case 'image': {
      if (!isObject(value)) return report(path, `must be a ${field.type} object`);
      unknownKeys(value, field.type === 'link' ? LINK_KEYS : IMAGE_KEYS, path, report);
      for (const [key, v] of Object.entries(value)) {
        if (v === null) continue;
        const numeric = key === 'width' || key === 'height';
        if (typeof v !== (numeric ? 'number' : 'string')) report(`${path}.${key}`, `must be a ${numeric ? 'number' : 'string'}`);
      }
      const main = field.type === 'link' ? 'href' : 'src';
      if (field.required && !value[main]) report(`${path}.${main}`, 'is required');
      break;
    }
    case 'list':
      if (!Array.isArray(value)) return report(path, 'must be an array');
      value.forEach((item, i) => validateValues(item, field.item ?? [], `${path}.${i}`, report));
      break;
    case 'group':
      validateValues(value, field.fields ?? [], path, report);
      break;
  }
}

function validateTokens(style: unknown, table: Record<string, Record<string, string>>, path: string, report: Report) {
  if (style === undefined || style === null) return;
  if (!isObject(style)) return report(path, 'must be an object');
  for (const [key, value] of Object.entries(style)) {
    const group = table[key];
    if (!group) {
      report(`${path}.${key}`, 'unknown style property');
      continue;
    }
    if (value === null) continue;
    if (key === 'hideOn' && !Array.isArray(value)) {
      report(`${path}.${key}`, 'must be an array');
      continue;
    }
    for (const token of Array.isArray(value) ? value : [value]) {
      if (typeof token !== 'string' || !Object.hasOwn(group, token)) {
        report(`${path}.${key}`, `"${String(token)}" is not one of: ${Object.keys(group).join(', ')}`);
      }
    }
  }
}

export function validateElements(elements: unknown, file: string, path = 'elements'): Issue[] {
  const [issues, report] = collector(file);
  if (elements === undefined) return issues;
  if (!isObject(elements)) {
    report(path, 'must be an object');
    return issues;
  }
  for (const [field, override] of Object.entries(elements)) {
    const at = `${path}[${field}]`;
    if (!isObject(override)) {
      report(at, 'must be an object');
      continue;
    }
    unknownKeys(override, ['style', 'attrs'], at, report);
    validateTokens(override.style, ELEMENT_STYLE, `${at}.style`, report);
    if (override.attrs !== undefined && !isObject(override.attrs)) report(`${at}.attrs`, 'must be an object');
    for (const name of Object.keys(isObject(override.attrs) ? override.attrs : {})) {
      if (/^(on|data-cms)|^(style|srcdoc|hidden)$/i.test(name)) report(`${at}.attrs.${name}`, 'this attribute is not allowed');
    }
  }
  return issues;
}

export function validatePage(file: string, page: unknown, blocks: Record<string, BlockDef>): Issue[] {
  const [issues, report] = collector(file);
  if (!isObject(page)) {
    report('', 'must be a JSON object');
    return issues;
  }
  unknownKeys(page, ['title', 'sections'], '', report);
  if (typeof page.title !== 'string' || !page.title) report('title', 'is required');
  if (!Array.isArray(page.sections)) {
    report('sections', 'must be an array');
    return issues;
  }
  const seen = new Set<string>();
  page.sections.forEach((section: unknown, i) => {
    const at = `sections[${i}]`;
    if (!isObject(section)) return report(at, 'must be an object');
    unknownKeys(section, ['id', 'type', 'variant', 'props', 'style', 'elements'], at, report);
    const { id, type, variant } = section;
    if (typeof id !== 'string' || !SECTION_ID.test(id)) report(`${at}.id`, 'must match s_[a-z0-9]{6}');
    else if (seen.has(id)) report(`${at}.id`, `duplicate section id "${id}"`);
    else seen.add(id);

    const def = typeof type === 'string' && Object.hasOwn(blocks, type) ? blocks[type] : undefined;
    if (!def) return report(`${at}.type`, `unknown block type "${String(type)}"`);
    if (!def.variants.some((v) => v.name === variant)) report(`${at}.variant`, `unknown variant "${String(variant)}" for ${def.type}`);
    validateValues(section.props, def.fields, `${at}.props`, report);
    validateTokens(section.style, SECTION_STYLE, `${at}.style`, report);
    issues.push(...validateElements(section.elements, file, `${at}.elements`));
  });
  return issues;
}

function validateFields(fields: unknown, path: string, report: Report): fields is FieldDef[] {
  if (!Array.isArray(fields) || fields.length === 0) {
    report(path, 'must be a non-empty array');
    return false;
  }
  let ok = true;
  const names = new Set<string>();
  fields.forEach((field: unknown, i) => {
    const at = `${path}[${i}]`;
    const fail = (p: string, m: string) => {
      ok = false;
      report(p, m);
    };
    if (!isObject(field)) return fail(at, 'must be an object');
    if (typeof field.name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(field.name)) fail(`${at}.name`, 'must be a camelCase name');
    else if (names.has(field.name)) fail(`${at}.name`, 'duplicate field name');
    else names.add(field.name);
    if (typeof field.label !== 'string' || !field.label) fail(`${at}.label`, 'is required');
    if (typeof field.type !== 'string' || !FIELD_TYPES.includes(field.type)) {
      return fail(`${at}.type`, `unknown field type "${String(field.type)}"`);
    }
    if (field.type === 'select') {
      const options = field.options;
      if (!Array.isArray(options) || !options.length || !options.every((o) => isObject(o) && typeof o.value === 'string' && typeof o.label === 'string')) {
        fail(`${at}.options`, 'select needs options: [{value, label}]');
      }
    }
    if (field.type === 'list' && !validateFields(field.item, `${at}.item`, report)) ok = false;
    if (field.type === 'group' && !validateFields(field.fields, `${at}.fields`, report)) ok = false;
  });
  return ok;
}

export function validateBlockDef(file: string, folder: string, def: unknown): Issue[] {
  const [issues, report] = collector(file);
  if (!isObject(def)) {
    report('', 'must be a JSON object');
    return issues;
  }
  unknownKeys(def, ['type', 'label', 'description', 'icon', 'variants', 'fields', 'defaults', 'defaultStyle', 'schema'], '', report);
  if (def.type !== folder) report('type', `must equal the folder name "${folder}"`);
  if (typeof def.label !== 'string' || !def.label) report('label', 'is required');
  if (
    !Array.isArray(def.variants) ||
    !def.variants.length ||
    !def.variants.every((v) => isObject(v) && typeof v.name === 'string' && /^[a-z0-9-]+$/.test(v.name) && typeof v.label === 'string')
  ) {
    report('variants', 'needs at least one {name, label}');
  }
  if (validateFields(def.fields, 'fields', report)) {
    validateValues(def.defaults, def.fields, 'defaults', report);
    for (const field of def.fields) {
      if (field.type === 'list' && isObject(def.defaults) && isEmpty(def.defaults[field.name])) {
        report(`defaults.${field.name}`, 'a list needs at least one default item (used as the item template)');
      }
    }
    const hint = def.schema;
    if (hint !== undefined) {
      if (!isObject(hint) || typeof hint.type !== 'string') report('schema', 'needs a "type"');
      else if (hint.items !== undefined) {
        const list = def.fields.find((f) => f.name === hint.items && f.type === 'list');
        if (!list) report('schema.items', 'must name a list field');
        else {
          for (const [key, name] of Object.entries(hint)) {
            if (key !== 'type' && key !== 'items' && !list.item!.some((f) => f.name === name)) {
              report(`schema.${key}`, `"${String(name)}" is not a field of ${list.name}`);
            }
          }
        }
      }
    }
  }
  validateTokens(def.defaultStyle, SECTION_STYLE, 'defaultStyle', report);
  return issues;
}

function strings(value: Obj, keys: string[], path: string, report: Report) {
  for (const key of keys) {
    const v = value[key];
    if (v !== undefined && v !== null && typeof v !== 'string') report(path + key, 'must be a string or null');
  }
}

function validateHead(head: unknown, report: Report) {
  if (head === undefined || head === null) return;
  if (!Array.isArray(head)) return report('head', 'must be an array');
  head.forEach((entry, i) => {
    const parsed = parseHeadEntry(entry);
    if (typeof parsed === 'string') report(`head[${i}]`, parsed);
  });
}

function validateSchemaField(schema: unknown, report: Report) {
  if (schema === undefined || schema === null) return;
  const valid = Array.isArray(schema) ? schema.every(isObject) : isObject(schema);
  if (!valid) report('schema', 'must be a JSON-LD object or an array of objects');
}

export function validateSeo(file: string, seo: unknown): Issue[] {
  const [issues, report] = collector(file);
  if (!isObject(seo)) {
    report('', 'must be a JSON object');
    return issues;
  }
  unknownKeys(seo, ['title', 'description', 'canonical', 'robots', 'image', 'imageAlt', 'og', 'twitter', 'schema', 'head'], '', report);
  strings(seo, ['title', 'description', 'canonical', 'image', 'imageAlt'], '', report);

  const nested = (key: string, allowed: string[], type: 'string' | 'boolean') => {
    const value = seo[key];
    if (value === undefined || value === null) return;
    if (!isObject(value)) return report(key, 'must be an object');
    unknownKeys(value, allowed, key, report);
    for (const [name, v] of Object.entries(value)) {
      if (v !== null && typeof v !== type) report(`${key}.${name}`, `must be a ${type}`);
    }
  };
  nested('robots', ['index', 'follow'], 'boolean');
  nested('og', ['title', 'description', 'type'], 'string');
  nested('twitter', ['card', 'title', 'description'], 'string');
  validateHead(seo.head, report);
  validateSchemaField(seo.schema, report);
  return issues;
}

export function validateGlobalSeo(file: string, seo: unknown): Issue[] {
  const [issues, report] = collector(file);
  if (!isObject(seo)) {
    report('', 'must be a JSON object');
    return issues;
  }
  const keys = ['siteName', 'titleTemplate', 'defaultImage', 'defaultImageAlt', 'locale', 'twitterSite'];
  unknownKeys(seo, [...keys, 'head', 'schema'], '', report);
  strings(seo, keys, '', report);
  if (!seo.siteName) report('siteName', 'is required');
  if (typeof seo.titleTemplate !== 'string' || !seo.titleTemplate.includes('%s')) report('titleTemplate', 'must contain %s');
  validateHead(seo.head, report);
  validateSchemaField(seo.schema, report);
  return issues;
}
