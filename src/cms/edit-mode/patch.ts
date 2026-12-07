/** Applying content, attribute and style changes to the live DOM. */
import { sanitizeRichText } from '../sanitize.ts';
import { ALL_ELEMENT_CLASSES, ALL_SECTION_CLASSES, elementStyleClasses, sectionStyleClasses } from '../style-map.ts';
import type { BindingKind, ElementOverride, ImageValue, LinkValue } from '../types.ts';
import { blankRel, extraAttrs, getPath, imageAttrs, isEmptyValue, linkAttrs, type AttrMap } from '../values.ts';

export interface PatchContext {
  /** one rendered <li>/item of a list, from the block templates */
  itemTemplate(section: Element, listPath: string): Element | null;
  icon(name: string): Node | null;
}

export const quote = (value: string) => `"${CSS.escape(value)}"`;
export const fileOf = (el: Element) => el.closest('[data-cms-file]')?.getAttribute('data-cms-file') ?? null;
export const sectionOf = (el: Element) => el.closest<HTMLElement>('[data-cms-section]');
export const sectionById = (id: string) => document.querySelector<HTMLElement>(`[data-cms-section=${quote(id)}]`);

/** Elements annotated with `attribute="path"` inside a section, or (sectionId null) in a content file. */
export function findBound(attribute: string, sectionId: string | null, path: string, file?: string | null): HTMLElement[] {
  const selector = `[${attribute}=${quote(path)}]`;
  if (sectionId) return [...(sectionById(sectionId)?.querySelectorAll<HTMLElement>(selector) ?? [])];
  return [...document.querySelectorAll<HTMLElement>(selector)].filter(
    (el) => !sectionOf(el) && (!file || fileOf(el) === file),
  );
}

export const textOf = (el: Element): string => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (copy.textContent ?? '').replace(/\n$/, '');
};

const overrideNames = (el: Element) => (el.getAttribute('data-cms-attrs') ?? '').split(' ').filter(Boolean);
const replacedValues = (el: Element): Record<string, string> => {
  try {
    return JSON.parse(el.getAttribute('data-cms-base') ?? '{}');
  } catch {
    return {};
  }
};

function setAttr(el: Element, name: string, value: string | null | undefined) {
  if (value === null || value === undefined) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

function storeReplaced(el: Element, replaced: Record<string, string>) {
  setAttr(el, 'data-cms-base', Object.keys(replaced).length ? JSON.stringify(replaced) : null);
}

/** Sets a field's own attributes without losing the element overrides on top of them. */
function setFieldAttrs(el: Element, attrs: AttrMap) {
  const overridden = overrideNames(el);
  const replaced = replacedValues(el);
  for (const [name, value] of Object.entries(attrs)) {
    if (!overridden.includes(name)) setAttr(el, name, value);
    else if (value === null) delete replaced[name];
    else replaced[name] = value;
  }
  storeReplaced(el, replaced);
  if (el.getAttribute('target') === '_blank') setAttr(el, 'rel', blankRel('_blank', el.getAttribute('rel')));
}

export function applyField(el: HTMLElement, value: unknown) {
  const kind = el.getAttribute('data-cms-kind') as BindingKind;
  const editing = el.isContentEditable;

  if (kind === 'text') {
    const text = value === null || value === undefined ? '' : String(value);
    if (textOf(el) !== text) el.textContent = text;
  } else if (kind === 'richtext') {
    const html = sanitizeRichText(value);
    if (sanitizeRichText(el.innerHTML) !== html) el.innerHTML = html;
  } else if (kind === 'link') {
    const link = (value ?? {}) as LinkValue;
    setFieldAttrs(el, linkAttrs(link));
    const label = el.querySelector('[data-cms-text]') ?? el;
    label.textContent = link.text ?? '';
  } else if (kind === 'image') {
    setFieldAttrs(el, imageAttrs(value as ImageValue));
  }
  // Never hide the element the user is typing in.
  el.hidden = !editing && isEmptyValue(kind, value);
}

function applyProp(el: Element, value: unknown, context: PatchContext) {
  const icon = el.querySelector('svg') && typeof value === 'string' ? context.icon(value) : null;
  if (icon) el.replaceChildren(icon);
}

/** Applies `source` to every bound element under `scope` (including itself). */
export function applyValues(scope: Element, source: unknown, context: PatchContext) {
  const list = scope.getAttribute('data-cms-list');
  if (list !== null) {
    setList(scope, getPath(source, list), source, context);
    return;
  }
  const field = scope.getAttribute('data-cms');
  if (field !== null) applyField(scope as HTMLElement, getPath(source, field));
  const prop = scope.getAttribute('data-cms-prop');
  if (prop !== null) applyProp(scope, getPath(source, prop), context);
  for (const child of [...scope.children]) applyValues(child, source, context);
}

const itemsOf = (container: Element) => [...container.children].filter((c) => c.hasAttribute('data-cms-item'));

/** Rewrites `<listPath>.<n>...` bindings of a cloned item to its new index. */
function renumber(item: Element, listPath: string, index: number) {
  item.setAttribute('data-cms-item', String(index));
  const pattern = new RegExp(`^${listPath.replace(/\d+/g, '\\d+').replace(/\./g, '\\.')}\\.\\d+(?=\\.|$)`);
  for (const el of [item, ...item.querySelectorAll('*')]) {
    for (const attribute of ['data-cms', 'data-cms-list', 'data-cms-prop']) {
      const path = el.getAttribute(attribute);
      if (path !== null) el.setAttribute(attribute, path.replace(pattern, () => `${listPath}.${index}`));
    }
  }
}

/** Makes a list match `value`: adds/removes items, then fills them. */
function setList(container: Element, value: unknown, source: unknown, context: PatchContext) {
  const values = Array.isArray(value) ? value : [];
  const listPath = container.getAttribute('data-cms-list')!;
  const existing = itemsOf(container);
  const section = sectionOf(container);
  const template = (section && context.itemTemplate(section, listPath)) ?? existing[0] ?? null;
  const blueprint = template?.cloneNode(true) as Element | undefined;

  existing.slice(values.length).forEach((item) => item.remove());
  for (let i = existing.length; i < values.length && blueprint; i++) {
    const item = document.importNode(blueprint, true);
    container.append(item);
  }
  itemsOf(container).forEach((item, index) => {
    renumber(item, listPath, index);
    applyValues(item, source, context);
  });
}

/** Patch of one binding: field, non-text value (icon, select) or whole list. */
export function patch(sectionId: string | null, path: string, file: string | null, value: unknown, context: PatchContext) {
  findBound('data-cms', sectionId, path, file).forEach((el) => applyField(el, value));
  findBound('data-cms-prop', sectionId, path, file).forEach((el) => applyProp(el, value, context));
  // The list's values are looked up by full path, so rebuild the nesting around `value`.
  const source = path.split('.').reduceRight<unknown>((inner, key) => ({ [key]: inner }), value);
  findBound('data-cms-list', sectionId, path, file).forEach((el) => setList(el, value, source, context));
}

/** Replaces the CMS-managed extra attributes (`elements[path].attrs`) of an element. */
export function patchAttrs(el: Element, attrs: ElementOverride['attrs']) {
  const replaced = replacedValues(el);
  for (const name of overrideNames(el)) setAttr(el, name, replaced[name]);
  const oldClasses = (el.getAttribute('data-cms-class') ?? '').split(' ').filter(Boolean);
  el.classList.remove(...oldClasses);
  el.removeAttribute('data-cms-class');

  const names: string[] = [];
  const nowReplaced: Record<string, string> = {};
  for (const [name, value] of Object.entries(extraAttrs(attrs))) {
    if (name === 'class') {
      el.classList.add(...value.split(/\s+/).filter(Boolean));
      el.setAttribute('data-cms-class', value);
      continue;
    }
    const before = el.getAttribute(name);
    if (before !== null) nowReplaced[name] = before;
    names.push(name);
    try {
      el.setAttribute(name, value);
    } catch {
      /* not a valid attribute name for the DOM */
    }
  }
  setAttr(el, 'data-cms-attrs', names.length ? names.join(' ') : null);
  storeReplaced(el, nowReplaced);
  if (el.getAttribute('target') === '_blank') setAttr(el, 'rel', blankRel('_blank', el.getAttribute('rel')));
}

export function patchElementStyle(el: Element, style: object | null | undefined) {
  el.classList.remove(...ALL_ELEMENT_CLASSES);
  el.classList.add(...elementStyleClasses(style));
}

/**
 * Applies `elements[path]` (attributes and style) to every bound element in
 * `elements`, clearing overrides that are no longer in the data.
 */
export function applyOverrides(elements: Element[], overrides: Record<string, ElementOverride> | null | undefined) {
  for (const el of elements) {
    const override = overrides?.[el.getAttribute('data-cms')!];
    patchAttrs(el, override?.attrs);
    patchElementStyle(el, override?.style);
  }
}

/**
 * Re-applies every binding of a file that is not made of sections (globals,
 * content/data/*). Wrappers of other files and sections are left alone.
 */
export function applyFile(file: string, data: Record<string, unknown>, context: PatchContext) {
  const outside = (el: Element) => !sectionOf(el) && fileOf(el) === file;

  const walk = (el: Element) => {
    if (el.hasAttribute('data-cms-section')) return;
    const own = el.getAttribute('data-cms-file');
    if (own !== null && own !== file) return;

    const list = el.getAttribute('data-cms-list');
    if (list !== null) {
      // A list the file does not have keeps what was deployed.
      if (getPath(data, list) !== undefined) applyValues(el, data, context);
      return;
    }
    const field = el.getAttribute('data-cms');
    if (field !== null) applyField(el as HTMLElement, getPath(data, field));
    for (const child of [...el.children]) walk(child);
  };

  const roots = document.querySelectorAll(`[data-cms-file=${quote(file)}]`);
  roots.forEach(walk);
  applyOverrides(
    [...document.querySelectorAll('[data-cms]')].filter(outside),
    data.elements as Record<string, ElementOverride> | undefined,
  );
}

export function patchSectionStyle(section: Element, style: object | null | undefined) {
  section.classList.remove(...ALL_SECTION_CLASSES);
  section.classList.add(...sectionStyleClasses(style));
}
