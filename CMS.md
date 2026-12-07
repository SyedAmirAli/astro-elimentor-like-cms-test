# How this site works with the CMS

For coding rules see `AGENTS.md`.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | local development |
| `npm run build` | `astro check`, build, then verify every `data-cms` binding in `dist/` |
| `npm run preview` | serve the build |
| `npm run cms:check` | rule checker, no build needed |
| `npm run test:check` | proves the checker catches each rule (`scripts/fixtures/`), plus SEO tests |

Environment (all optional): `PUBLIC_SITE_URL` overrides `cms.config.json`'s `siteUrl`;
`PUBLIC_CMS_ADMIN_ORIGINS` lists the admin origins allowed to edit (comma separated).
In GitHub Actions they come from the repository variables `SITE_URL` and `CMS_ADMIN_ORIGINS`.

## First things to change on a new site

`cms.config.json` (name, siteUrl), `content/globals/site.json`, `footer.json`,
`content/globals/seo.json` (`siteName`, `titleTemplate`, the sample Organization/WebSite
`schema` with its `https://example.com` URLs) and `public/og-default.png`.

## Blocks

`src/blocks/<type>/block.json` describes fields; `Block.astro` renders them. The build
publishes `/_cms/manifest.json` (block definitions and routes) and `/_cms/blocks`
(pre-rendered templates the editor clones to insert sections without a server).

## SEO

`src/cms/seo.ts` merges `globals/seo.json`, `content/seo/<slug>.json`, automatic defaults
and `head[]`; `SeoHead.astro` prints it. Order: charset, viewport, title, description,
canonical, robots, icon, og, twitter, site `head[]`, page `head[]`, JSON-LD, theme variables.

## Edit mode (protocol v1)

The runtime (`src/cms/edit-mode/`) is downloaded only when the page is inside an iframe and
was opened with `?cms-edit=1` (remembered for the tab; `?cms-edit=0` clears it). It accepts
messages only from the parent window on an allowed origin: `PUBLIC_CMS_ADMIN_ORIGINS`,
`http://localhost:8000`, `http://127.0.0.1:8000`.

Try it with the harness: `npm run build && npm run preview -- --port 8000`, then open
`http://localhost:8000/_cms/harness.html`.

## Decisions

Choices made where the specification was silent or could not be followed literally.

**Content formats**
- Page file: `{ "title", "sections": [] }`.
- `block.json`: `type, label, description, icon, variants[{name,label}], fields[], defaults,
  defaultStyle, schema`. List item fields are in `item`, group fields in `fields`, select
  options are `[{value,label}]`. Every block has at least one variant; list items are objects;
  every list has at least one default item.
- `Section.astro` draws the section root and container; `Block.astro` draws the inside.
- Unknown keys in pages, SEO files and block definitions are errors (catches typos).
- `site.social` is a list of link objects; `footer.columns` is `[{title, links[]}]`.

**Code layout**
- Astro ignores `_` folders in `src/pages`, so `/_cms/blocks` and `/_cms/manifest.json` are
  injected as routes in `astro.config.mjs`.
- Pure TypeScript modules are shared by the build, the Node scripts (type stripping) and the
  edit runtime. Added to the spec's list: `head-tags.ts`, `seo-merge.ts`, `routes.ts`,
  `values.ts`, `theme.ts`, `Icon.astro`, `edit-mode/patch.ts`.
- Style tokens map to `cms-*` classes in `global.css`, unlayered so they beat utilities.
- `engines.node` is `>=22.12` as specified, but Astro 7 itself asks for a newer 22.x;
  `node-version: 22` in the workflows resolves to the latest 22. TypeScript is pinned to 6
  (`@astrojs/check` does not accept 7 yet).

**Attributes**
- `elements[path].attrs` allows any attribute except `on*`, `style`, `srcdoc`, `hidden` and
  `data-cms*`; `class` is appended; `javascript:` URLs become `#`.

**SEO**
- Only per-page key-values count as explicit. `siteName`, `locale`, `twitterSite` and the
  default image are automatic values, so a `head[]` entry overrides them.
- A page `head[]` entry beats a site-wide one with the same identity; repeats inside one
  array are kept (several `og:image` tags are legitimate).
- Title: page SEO title, else page title, else site name; no template if it equals the site name.
- A canonical set in `head[]` also becomes `og:url`.
- `/404` and `/_cms/*` default to noindex. `/favicon.svg` is an automatic icon link.
- A missing `@context` is a warning.

**Checks**
- `check-bindings` accepts an omitted optional field if the block declares it. Fields of
  globals and data files must exist in the JSON.

**Edit protocol (additions, all backwards compatible)**
- `patch` on a list path with an array value adds, removes and refills items.
- Icon/select values are marked `data-cms-prop` (not listed in `page.bindings`) and can be
  patched by path; icons swap live.
- `select`, `patch-attrs` and `patch-style` accept an optional `file` to disambiguate
  bindings outside sections (`sectionId: null`).
- `select` with a path like `props.items.2` outlines that list item.
- Alt+click on a link sends `navigate` and follows same-origin links by script (browsers
  would otherwise download them). External links are only reported.
- Clicking a `<summary>` selects and still opens the `<details>`.
- Before the admin sends its first message the page cannot know its origin, so `ready` and
  `page` are posted to the referrer if allowed, else to each allowed origin. The admin
  should send `hello` when the iframe loads.
- The harness is same-origin with the site, so the site must be served on port 8000 (or
  built with that origin in `PUBLIC_CMS_ADMIN_ORIGINS`).

**Visual editor (Phase 1b)**
- `apply-page` reconciles `<main>` to the given page JSON; a section whose type or variant
  differs is rebuilt from its template. It does nothing when `<main>` belongs to another file,
  except on the 404 page, where it builds a page that is not deployed yet.
- `apply-file` re-applies bindings and `elements[path]` of one non-section file. A list that
  is empty on the deployed page has no item to copy, so it fills after the next deploy.
- Both cancel inline editing first (the editor's draft wins) and always answer with `page`.
- New page → admin message `key` (`key, ctrl, shift`): after a click the focus is inside the
  iframe, so Ctrl/Cmd+Z, +D, +S, Delete and Escape are forwarded to the editor. Not sent
  while typing (except save).
- Headless test: `PLAYWRIGHT_DIR=/path/to/dir-with-node_modules npm run test:edit` after
  `npm run build`. Playwright is deliberately not a project dependency.

**Deploy**
- Both presets also pass `PUBLIC_CMS_ADMIN_ORIGINS`; `SSH_PORT` may be left unset.
- Actions use Node 24 based releases (`checkout@v7`, `setup-node@v7`,
  `FTP-Deploy-Action@v4.4.0`).
