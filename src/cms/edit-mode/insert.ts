/** Block templates from /_cms/blocks and section insert / move / remove. */
import type { Page, Section } from '../types.ts';
import { applyOverrides, applyValues, patchSectionStyle, quote, sectionById, type PatchContext } from './patch.ts';

let templates: Document | null = null;
let loading: Promise<void> | null = null;

export function loadTemplates(): Promise<void> {
  loading ??= fetch('/_cms/blocks')
    .then(async (response) => {
      if (!response.ok) throw new Error(`/_cms/blocks answered ${response.status}`);
      templates = new DOMParser().parseFromString(await response.text(), 'text/html');
    })
    .catch((error: unknown) => {
      loading = null;
      console.warn('[cms] block templates unavailable', error);
    });
  return loading;
}

function template(kind: 'block' | 'item', type: string, variant: string): Element | null {
  const el = templates?.querySelector<HTMLTemplateElement>(`template[data-cms-${kind}-template=${quote(`${type}:${variant}`)}]`);
  return el?.content.firstElementChild ?? null;
}

export const context: PatchContext = {
  itemTemplate(section, listPath) {
    const root = template('item', section.getAttribute('data-cms-type') ?? '', section.getAttribute('data-cms-variant') ?? '');
    const zeroed = listPath.replace(/\.\d+(?=\.|$)/g, '.0');
    return root?.querySelector(`[data-cms-list=${quote(zeroed)}] > [data-cms-item]`) ?? null;
  },
  icon(name) {
    const el = templates?.querySelector<HTMLTemplateElement>(`template[data-cms-icon=${quote(name)}]`);
    const svg = el?.content.querySelector('svg');
    return svg ? document.importNode(svg, true) : null;
  },
};

const sections = (parent: Element) => [...parent.querySelectorAll<HTMLElement>(':scope > [data-cms-section]')];

function place(main: Element, section: Element, index: number) {
  const others = sections(main).filter((el) => el !== section);
  const before = others[Math.max(0, index)];
  if (before) main.insertBefore(section, before);
  else if (others.length) others.at(-1)!.after(section);
  else main.append(section);
}

export async function insertSection(index: number, data: Section): Promise<void> {
  await loadTemplates();
  const main = document.querySelector('main');
  const source = template('block', data.type, data.variant);
  if (!main || !source) {
    console.warn(`[cms] no template for ${data.type}:${data.variant}`);
    return;
  }
  sectionById(data.id)?.remove();
  const section = document.importNode(source, true) as HTMLElement;
  section.setAttribute('data-cms-section', data.id);
  place(main, section, index);
  fillSection(section, data);
}

function fillSection(section: Element, data: Section) {
  patchSectionStyle(section, data.style);
  applyValues(section, { props: data.props ?? {} }, context);
  applyOverrides([...section.querySelectorAll('[data-cms]')], data.elements);
}

export function moveSection(id: string, toIndex: number) {
  const section = sectionById(id);
  if (section?.parentElement) place(section.parentElement, section, toIndex);
}

export function removeSection(id: string) {
  sectionById(id)?.remove();
}

/**
 * Makes the page match a draft: sections are updated, moved, inserted from the
 * block templates and removed until the DOM equals `page.sections`.
 */
export async function applyPage(file: string, page: Page): Promise<void> {
  await loadTemplates();
  const main = document.querySelector<HTMLElement>('main');
  if (!main) return;

  if (main.getAttribute('data-cms-file') !== file) {
    // A page that is not deployed yet is served as the 404 page: build it there.
    if (document.body.dataset.cmsSeoFile !== 'content/seo/404.json') return;
    main.replaceChildren();
    main.setAttribute('data-cms-file', file);
    document.body.dataset.cmsPageFile = file;
  }

  const wanted = page.sections ?? [];
  const ids = new Set(wanted.map((section) => section.id));
  for (const el of sections(main)) if (!ids.has(el.getAttribute('data-cms-section')!)) el.remove();

  let index = 0;
  for (const data of wanted) {
    const existing = sectionById(data.id);
    // A different block or variant has different markup, so it is rebuilt.
    if (existing && existing.dataset.cmsType === data.type && existing.dataset.cmsVariant === data.variant) {
      fillSection(existing, data);
      if (sections(main)[index] !== existing) place(main, existing, index);
    } else {
      existing?.remove();
      await insertSection(index, data);
    }
    // A block without a template is not in the DOM and takes no position.
    if (sectionById(data.id)) index++;
  }
}
