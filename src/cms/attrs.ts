/**
 * Helpers that make markup editable. Every editable element MUST get its
 * attributes from here (see AGENTS.md); they emit the `data-cms*` annotations,
 * the field's own attributes and the per-element overrides.
 */
import { elementStyleClasses, sectionStyleClasses } from './style-map.ts';
import type { Bindable, BindingKind, ImageValue, LinkValue, Section } from './types.ts';
import { blankRel, extraAttrs, getPath, imageAttrs, isEmptyValue, linkAttrs, type AttrMap } from './values.ts';

type Html = Record<string, string | number | boolean | undefined>;

interface FieldOptions {
  class?: string;
}

/** Attributes + classes for one bound element, with `elements[path]` merged in. */
export function mergeElement(source: Bindable, path: string, base: AttrMap = {}, className = ''): Html {
  const override = source.elements?.[path];
  const extra = extraAttrs(override?.attrs);
  const classes = [className, ...elementStyleClasses(override?.style), extra.class ?? ''].filter(Boolean).join(' ');

  const out: Html = {};
  for (const [name, value] of Object.entries(base)) if (value !== null) out[name] = value;

  // Remember what the overrides replaced so the editor can restore it.
  const replaced: Record<string, string> = {};
  const names: string[] = [];
  for (const [name, value] of Object.entries(extra)) {
    if (name === 'class') continue;
    if (base[name] !== undefined && base[name] !== null) replaced[name] = base[name];
    names.push(name);
    out[name] = value;
  }
  if (out.target === '_blank') out.rel = blankRel('_blank', (out.rel as string | undefined) ?? null)!;
  if (names.length) out['data-cms-attrs'] = names.join(' ');
  if (Object.keys(replaced).length) out['data-cms-base'] = JSON.stringify(replaced);
  if (extra.class) out['data-cms-class'] = extra.class;
  if (classes) out.class = classes;
  return out;
}

export function createCms(source: Bindable) {
  const value = (path: string): unknown => getPath(source, path);

  return {
    value,
    /** Root element of a section (used by Section.astro). */
    section: (): Html => sectionAttrs(source as Section),
    text(path: string): string {
      const v = value(path);
      return v === null || v === undefined ? '' : String(v);
    },
    /** Spread on the element that shows the field: `<h2 {...cms.field('props.title', 'text')}>`. */
    field(path: string, kind: BindingKind, options: FieldOptions = {}): Html {
      const v = value(path);
      const base = kind === 'link' ? linkAttrs(v as LinkValue) : kind === 'image' ? imageAttrs(v as ImageValue) : {};
      return {
        'data-cms': path,
        'data-cms-kind': kind,
        ...(isEmptyValue(kind, v) ? { hidden: true } : {}),
        ...mergeElement(source, path, base, options.class),
      };
    },
    /** For values that are not text on screen (icon, select, boolean, number). */
    prop(path: string): Html {
      return { 'data-cms-prop': path };
    },
    list(path: string): Html {
      return { 'data-cms-list': path };
    },
    item(index: number): Html {
      return { 'data-cms-item': index };
    },
  };
}

export type Cms = ReturnType<typeof createCms>;

/** Wrapper of everything bound to one content file. */
export function fileAttrs(file: string): Html {
  return { 'data-cms-file': file };
}

export function sectionAttrs(section: Section): Html {
  return {
    'data-cms-section': section.id,
    'data-cms-type': section.type,
    'data-cms-variant': section.variant,
    class: ['cms-section', ...sectionStyleClasses(section.style)].join(' '),
  };
}
