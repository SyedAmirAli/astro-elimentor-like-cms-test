/**
 * Style tokens -> class names. Pure and dependency-free: the build, the edit
 * runtime and (later) the admin use the same table. The classes themselves are
 * defined in src/styles/global.css.
 */
export const SECTION_STYLE = {
  background: {
    default: 'cms-bg-default',
    surface: 'cms-bg-surface',
    primary: 'cms-bg-primary',
    dark: 'cms-bg-dark',
  },
  paddingY: {
    none: 'cms-py-none',
    sm: 'cms-py-sm',
    md: 'cms-py-md',
    lg: 'cms-py-lg',
    xl: 'cms-py-xl',
  },
  align: { left: 'cms-align-left', center: 'cms-align-center' },
  hideOn: { mobile: 'cms-hide-mobile', desktop: 'cms-hide-desktop' },
} as const;

export const ELEMENT_STYLE = {
  align: { left: 'cms-text-left', center: 'cms-text-center', right: 'cms-text-right' },
  color: {
    default: 'cms-color-default',
    muted: 'cms-color-muted',
    primary: 'cms-color-primary',
    contrast: 'cms-color-contrast',
  },
  size: {
    sm: 'cms-size-sm',
    base: 'cms-size-base',
    lg: 'cms-size-lg',
    xl: 'cms-size-xl',
    '2xl': 'cms-size-2xl',
    '3xl': 'cms-size-3xl',
  },
  weight: { normal: 'cms-weight-normal', medium: 'cms-weight-medium', bold: 'cms-weight-bold' },
} as const;

export const SECTION_STYLE_DEFAULTS = { background: 'default', paddingY: 'lg', align: 'left' } as const;

type Table = Record<string, Record<string, string>>;
type Style = object | null | undefined;

function lookup(table: Table, key: string, token: unknown): string | undefined {
  const group = table[key];
  return typeof token === 'string' && group && Object.hasOwn(group, token) ? group[token] : undefined;
}

export function sectionStyleClasses(style: Style): string[] {
  const s = (style ?? {}) as Record<string, unknown>;
  const classes: string[] = [];
  for (const key of ['background', 'paddingY', 'align'] as const) {
    classes.push(lookup(SECTION_STYLE, key, s[key]) ?? SECTION_STYLE[key][SECTION_STYLE_DEFAULTS[key] as never]);
  }
  for (const device of Array.isArray(s.hideOn) ? s.hideOn : []) {
    const cls = lookup(SECTION_STYLE, 'hideOn', device);
    if (cls) classes.push(cls);
  }
  return classes;
}

export function elementStyleClasses(style: Style): string[] {
  return Object.entries((style ?? {}) as Record<string, unknown>)
    .map(([key, token]) => lookup(ELEMENT_STYLE, key, token))
    .filter((cls): cls is string => Boolean(cls));
}

const all = (table: Table) => Object.values(table).flatMap((group) => Object.values(group));
export const ALL_SECTION_CLASSES: string[] = all(SECTION_STYLE);
export const ALL_ELEMENT_CLASSES: string[] = all(ELEMENT_STYLE);
