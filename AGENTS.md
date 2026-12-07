# AGENTS.md — rules for coding agents

## 1. What this repository is

A static **Astro** website that is also edited by a visual CMS. The CMS reads and writes
the JSON files in `content/` and edits the page inside an iframe using the `data-cms*`
attributes in the HTML. **The visual editor only works while these rules are followed.**
`npm run cms:check` and `npm run build` enforce them; CI runs both on every pull request.

No React or other UI framework. Astro components, Tailwind v4, small vanilla TypeScript.

## 2. Directory map

| Path | What it is |
|---|---|
| `cms.config.json` | site name, `siteUrl`, content and blocks folders |
| `content/pages/<slug>.json` | block pages (title + sections) |
| `content/seo/<slug>.json` | SEO of **every** route, block page or code page |
| `content/globals/{site,header,footer,theme,seo}.json` | shared content, theme tokens, site-wide SEO |
| `content/data/*.json` | content of code pages |
| `src/blocks/<type>/{block.json,Block.astro}` | one folder per block |
| `src/cms/` | CMS runtime (renderer, helpers, SEO, validation, edit mode). Do not change unless asked |
| `src/layouts/` | `BaseLayout`, header, footer |
| `src/pages/` | `[...slug].astro` (block pages), code pages, `404.astro`, `_cms/` (CMS endpoints) |
| `src/styles/global.css` | theme variables, shared classes, style tokens |
| `public/` | small static files only |
| `workflows/` | deploy presets; the active one is `.github/workflows/deploy.yml` |

Slug and route: `home` → `/`, `about` → `/about`, `services--web` → `/services/web`.

## 3. How pages work

**Block page** (preferred): add `content/pages/<slug>.json`. No code needed.

```json
{
  "title": "Services",
  "sections": [
    {
      "id": "s_7f2a9c",
      "type": "hero",
      "variant": "centered",
      "props": { "title": "Our services", "primaryCta": { "text": "Contact", "href": "/contact" } },
      "style": { "background": "default", "paddingY": "lg", "align": "center", "hideOn": [] },
      "elements": {
        "props.title": { "style": { "color": "primary", "size": "3xl" }, "attrs": { "id": "intro" } }
      }
    }
  ]
}
```

- `id` must match `^s_[a-z0-9]{6}$` and be unique in the page. Never reuse or renumber ids.
- `type` is a folder in `src/blocks`; `variant` is one listed in its `block.json`.
- `props` may only contain fields declared in `block.json`.
- `elements[<field path>]` holds per-element style tokens and extra HTML attributes
  (`title`, `rel`, `aria-*`, `data-*`, `id`, …). Event handlers (`on*`), `style`,
  `srcdoc`, `hidden` and `data-cms*` are refused.

**Code page**: a hand-written `.astro` file in `src/pages` (see section 5). Use it only when
blocks cannot express the layout. A route must not exist both as a code page and a block page.

Every new route also gets `content/seo/<slug>.json`.

## 4. How to add a block

Create `src/blocks/<type>/` with the two files. It is discovered automatically; nothing else
to register.

### block.json

```json
{
  "type": "pricing",
  "label": "Pricing",
  "description": "Plans side by side.",
  "icon": "tags",
  "variants": [{ "name": "default", "label": "Default" }],
  "fields": [
    { "name": "title", "type": "text", "label": "Title", "required": true },
    { "name": "intro", "type": "textarea", "label": "Intro" },
    { "name": "details", "type": "richtext", "label": "Details" },
    { "name": "yearly", "type": "boolean", "label": "Show yearly prices" },
    { "name": "highlight", "type": "number", "label": "Highlighted plan" },
    { "name": "tone", "type": "select", "label": "Tone",
      "options": [{ "value": "calm", "label": "Calm" }, { "value": "bold", "label": "Bold" }] },
    { "name": "cta", "type": "link", "label": "Button" },
    { "name": "image", "type": "image", "label": "Image" },
    { "name": "plans", "type": "list", "label": "Plans", "itemLabel": "Plan",
      "item": [{ "name": "name", "type": "text", "label": "Name", "required": true }] },
    { "name": "footnote", "type": "group", "label": "Footnote",
      "fields": [{ "name": "text", "type": "text", "label": "Text" }] }
  ],
  "defaults": { "title": "Pricing", "plans": [{ "name": "Starter" }] },
  "defaultStyle": { "background": "default", "paddingY": "lg", "align": "center" }
}
```

| Field type | Value in `props` |
|---|---|
| `text`, `textarea` | string |
| `richtext` | HTML string; only `p strong em a ul ol li br h3 h4` survive |
| `number` / `boolean` | number / true, false |
| `select` | one of `options[].value` (`"format": "icon"` = lucide icon names) |
| `link` | `{ "text", "href", "target", "rel", "title" }` |
| `image` | `{ "src", "alt", "title", "width", "height", "loading" }` |
| `list` | array of objects described by `item` |
| `group` | object described by `fields` |

Rules:
- `type` equals the folder name. At least one variant (use `default` if there is only one).
- `defaults` must satisfy every `required` field, and every list needs **at least one**
  default item (it is the template the editor clones). The editor shows new sections with
  these defaults.
- Optional `schema` hint: the CMS "Generate from page" button builds JSON-LD from it.
  `type` is the schema.org type, `items` names a list field, every other key maps a schema
  role to a field of one item. The FAQ block uses:
  `"schema": { "type": "FAQPage", "items": "items", "question": "question", "answer": "answer" }`

### Block.astro

The component renders the **inside** of the section (`Section.astro` draws the `<section>`
and the container). It receives `cms` and `variant`.

```astro
---
import type { BlockProps } from '../../cms/registry';
import { sanitizeRichText } from '../../cms/sanitize';

const { cms, variant } = Astro.props as BlockProps;
const plans = (cms.value('props.plans') ?? []) as unknown[];
---

<h2 {...cms.field('props.title', 'text', { class: 'heading' })}>{cms.text('props.title')}</h2>
<p {...cms.field('props.intro', 'text', { class: 'lead' })}>{cms.text('props.intro')}</p>
<div {...cms.prop('props.yearly')} data-yearly={String(cms.value('props.yearly') ?? false)}></div>
<div {...cms.prop('props.highlight')} data-highlight={cms.value('props.highlight')}></div>
<div {...cms.prop('props.tone')} class:list={[cms.value('props.tone') === 'bold' && 'font-bold']}></div>
<p {...cms.field('props.footnote.text', 'text', { class: 'text-muted' })}>{cms.text('props.footnote.text')}</p>
<div {...cms.field('props.details', 'richtext', { class: 'prose-cms' })} set:html={sanitizeRichText(cms.value('props.details'))} />
<a {...cms.field('props.cta', 'link', { class: 'btn btn-primary' })}><span data-cms-text>{cms.text('props.cta.text')}</span></a>
<img {...cms.field('props.image', 'image', { class: 'w-full' })} />
<ul {...cms.list('props.plans')}>
  {plans.map((_, i) => (
    <li {...cms.item(i)}>
      <h3 {...cms.field(`props.plans.${i}.name`, 'text')}>{cms.text(`props.plans.${i}.name`)}</h3>
    </li>
  ))}
</ul>
```

- **Every declared field** goes through a helper, with the path written literally in the call
  (the checker reads the source): `cms.field(path, kind)` for text, textarea (`'text'`),
  richtext, link, image; `cms.list(path)` for lists; `cms.prop(path)` on the wrapper plus
  `cms.value(path)` for select, boolean and number.
- Pass classes through the helper (`{ class }`), not as a separate `class` attribute.
- Link text goes in `<span data-cms-text>` when the link has other children (icons).
- Items are **direct children** of the `cms.list()` element and carry `cms.item(i)`.
- **The `hidden` rule:** never wrap a field in a condition (`{title && …}`). Always render
  it; the helper adds `hidden` when it is empty, so the editor can fill it live.
- All variants render all fields; variants change layout only.
- Rich text is always output through `sanitizeRichText`.

## 5. How to write a code page

```astro
---
import data from '../../content/data/team.json';
import { createCms } from '../cms/attrs';
import BaseLayout from '../layouts/BaseLayout.astro';

const cms = createCms(data);
---

<BaseLayout file="content/data/team.json" title="Team">
  <h1 {...cms.field('title', 'text')}>{cms.text('title')}</h1>
</BaseLayout>
```

- Always render inside `BaseLayout`.
- Texts, links and images live in `content/data/<name>.json` and are printed with the cms
  helpers. Paths are relative to that file. Keys must exist in the JSON (use `""`/`null`).
- Hard-coded text cannot be edited visually. Do not hard-code content.
- Never write `<head>` tags. Add `content/seo/<slug>.json` instead.
- See `src/pages/contact.astro`.

## 6. SEO rules

- One file per route: `content/seo/<slug>.json`. A missing file means all defaults.
- Keys: `title, description, canonical, robots{index,follow}, image, imageAlt,
  og{title,description,type}, twitter{card,title,description}, schema, head[]`.
- Automatic: canonical (site URL + route), og:url, og/twitter title and description,
  default image, `<title>` from `titleTemplate`, robots.
- Precedence: **key-value field > `head[]` entry > automatic default**.
- `head[]`: each string is exactly one `meta`, `link`, `script`, `style` or `noscript` element.
- `schema`: raw JSON-LD (object, array or `@graph`), printed as given.
- `robots.index: false` also removes the page from the sitemap.
- Site-wide values: `content/globals/seo.json`.

## 7. Styling rules

- Tokens only. Colors, fonts, radius and width come from `content/globals/theme.json`.
- Use Tailwind with the theme names: `text-fg text-muted text-primary bg-bg bg-surface
  bg-surface-alt border-line rounded-theme font-heading`. No hex colors in components.
- No `style=` attributes and no `<style>` blocks in blocks.
- Section style: `background default|surface|primary|dark`, `paddingY none|sm|md|lg|xl`,
  `align left|center`, `hideOn mobile|desktop`. Element style: `align left|center|right`,
  `color default|muted|primary|contrast`, `size sm|base|lg|xl|2xl|3xl`,
  `weight normal|medium|bold`. The mapping is `src/cms/style-map.ts`.
- React to section alignment with the `section-center:` variant.

## 8. Media

- Images, video, PDF and fonts live in R2; put their URLs in content.
- Never commit large binaries. Nothing over 500 KB may be in `public/`.
- CSS and JavaScript stay in this repository.
- Every image needs `alt` (empty only if decorative) and, ideally, `width` and `height`.

## 9. Never

- Never write `<title>`, `<meta>` or `<link>` in `.astro` files.
- Never remove or rename `data-cms*` attributes or bypass the helpers.
- Never change section ids of existing sections.
- Never add React, a CSS framework or a heavy dependency.
- Never fetch from an API at build time; the build must work with no secrets.
- Never put secrets in the repository or in `PUBLIC_*` variables.
- Never silence `cms:check` by editing the checker.

## 10. Before finishing

Always run, and fix everything they report:

```bash
npm run cms:check && npm run build
```

If you changed the checker or SEO logic, also run `npm run test:check`.

## 11. Commit messages

Short imperative subject (max 72 characters), optionally prefixed with the area:
`content: update home hero`, `block: add pricing`, `seo: describe services page`.
Explain *why* in the body when it is not obvious.
