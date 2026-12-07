export type FieldType =
  | 'text'
  | 'textarea'
  | 'richtext'
  | 'number'
  | 'boolean'
  | 'select'
  | 'link'
  | 'image'
  | 'list'
  | 'group';

/** Binding kinds of the edit protocol (docs: CMS.md). */
export type BindingKind = 'text' | 'richtext' | 'link' | 'image';

export interface SelectOption {
  value: string;
  label: string;
}

export interface FieldDef {
  name: string;
  type: FieldType;
  label: string;
  required?: boolean;
  help?: string;
  /** select only */
  options?: SelectOption[];
  /** select only: "icon" = options are lucide icon names */
  format?: 'icon';
  /** list only: fields of one item */
  item?: FieldDef[];
  /** list only: singular name shown by the editor */
  itemLabel?: string;
  /** group only */
  fields?: FieldDef[];
}

export interface VariantDef {
  name: string;
  label: string;
}

export interface SchemaHint {
  type: string;
  /** name of a list field; the other keys name fields inside one item */
  items?: string;
  [key: string]: string | undefined;
}

export interface BlockDef {
  type: string;
  label: string;
  description?: string;
  icon?: string;
  variants: VariantDef[];
  fields: FieldDef[];
  defaults: Record<string, unknown>;
  defaultStyle?: SectionStyle;
  schema?: SchemaHint;
}

export interface LinkValue {
  text?: string | null;
  href?: string | null;
  target?: string | null;
  rel?: string | null;
  title?: string | null;
}

export interface ImageValue {
  src?: string | null;
  alt?: string | null;
  title?: string | null;
  width?: number | null;
  height?: number | null;
  loading?: 'lazy' | 'eager' | null;
}

export interface SectionStyle {
  background?: 'default' | 'surface' | 'primary' | 'dark';
  paddingY?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  align?: 'left' | 'center';
  hideOn?: ('mobile' | 'desktop')[];
}

export interface ElementStyle {
  align?: 'left' | 'center' | 'right' | null;
  color?: 'default' | 'muted' | 'primary' | 'contrast' | null;
  size?: 'sm' | 'base' | 'lg' | 'xl' | '2xl' | '3xl' | null;
  weight?: 'normal' | 'medium' | 'bold' | null;
}

export interface ElementOverride {
  style?: ElementStyle;
  attrs?: Record<string, string | number | boolean | null>;
}

/** Anything fields can be bound to: a section, a globals file or a data file. */
export interface Bindable {
  elements?: Record<string, ElementOverride>;
  [key: string]: unknown;
}

export interface Section extends Bindable {
  id: string;
  type: string;
  variant: string;
  props: Record<string, unknown>;
  style?: SectionStyle;
}

export interface Page {
  title: string;
  sections: Section[];
}

export interface Seo {
  title?: string | null;
  description?: string | null;
  canonical?: string | null;
  robots?: { index?: boolean; follow?: boolean } | null;
  image?: string | null;
  imageAlt?: string | null;
  og?: { title?: string | null; description?: string | null; type?: string | null } | null;
  twitter?: { card?: string | null; title?: string | null; description?: string | null } | null;
  schema?: unknown;
  head?: string[] | null;
}

export interface GlobalSeo {
  siteName: string;
  titleTemplate: string;
  defaultImage?: string | null;
  defaultImageAlt?: string | null;
  locale?: string | null;
  twitterSite?: string | null;
  head?: string[] | null;
  schema?: unknown;
}

export interface SiteInfo extends Bindable {
  name: string;
  tagline?: string | null;
  logo?: ImageValue | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  social?: LinkValue[];
}

export interface HeaderContent extends Bindable {
  links: LinkValue[];
  cta?: LinkValue | null;
}

export interface FooterContent extends Bindable {
  text?: string | null;
  columns: { title: string; links: LinkValue[] }[];
  copyright?: string | null;
}

export interface Theme {
  colors: {
    primary: string;
    primaryContrast: string;
    background: string;
    surface: string;
    surfaceAlt: string;
    text: string;
    muted: string;
    border: string;
  };
  fonts: { heading: string; body: string };
  radius: string;
  containerWidth: string;
}

export interface RouteInfo {
  route: string;
  kind: 'blocks' | 'code';
  file: string;
  seoFile: string;
}
