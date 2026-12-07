/**
 * Page side of the visual edit protocol v1 (see CMS.md). Loaded only inside the
 * CMS editor iframe.
 */
import type { BindingKind, BlockDef, ElementOverride, FieldDef, Page, Section } from '../types.ts';
import { createInline } from './inline.ts';
import { applyPage, context, insertSection, loadTemplates, moveSection, removeSection } from './insert.ts';
import { createOverlay } from './overlay.ts';
import { applyFile, fileOf, findBound, patch, patchAttrs, patchElementStyle, patchSectionStyle, sectionById, sectionOf, textOf } from './patch.ts';

interface Binding {
  file: string | null;
  sectionId: string | null;
  path: string;
  kind: BindingKind;
}

interface Crumb {
  label: string;
  sectionId: string | null;
  path: string | null;
}

const LOCAL_ORIGINS = ['http://localhost:8000', 'http://127.0.0.1:8000'];

function allowedOrigins(): Set<string> {
  const configured = (import.meta.env.PUBLIC_CMS_ADMIN_ORIGINS ?? '').split(',');
  const origins = [...configured, ...LOCAL_ORIGINS].flatMap((value) => {
    try {
      return value.trim() ? [new URL(value.trim()).origin] : [];
    } catch {
      return [];
    }
  });
  return new Set(origins);
}

const bindingOf = (el: Element): Binding => ({
  file: fileOf(el),
  sectionId: sectionOf(el)?.dataset.cmsSection ?? null,
  path: el.getAttribute('data-cms')!,
  kind: el.getAttribute('data-cms-kind') as BindingKind,
});

const sectionInfo = (el: HTMLElement) => ({
  id: el.dataset.cmsSection!,
  type: el.dataset.cmsType!,
  variant: el.dataset.cmsVariant!,
});

const humanize = (value: string) =>
  value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());

let started = false;

export function start() {
  if (started) return;
  started = true;

  const allowed = allowedOrigins();
  let parentOrigin: string | null = null;
  let inlineEnabled = true;
  let blocks: Record<string, BlockDef> = {};
  let lastPage = '';
  const overlay = createOverlay();

  /* ---------- messaging ---------- */

  const send = (name: string, payload: object) => {
    const message = { type: `cms:${name}`, ...payload };
    let targets = parentOrigin ? [parentOrigin] : [...allowed];
    if (!parentOrigin && document.referrer) {
      const referrer = new URL(document.referrer).origin;
      if (allowed.has(referrer)) targets = [referrer];
    }
    // Before the admin has spoken, the browser only delivers to the matching origin.
    for (const origin of targets) window.parent.postMessage(message, origin);
  };

  const pageState = () => {
    const bindings = new Map<string, Binding>();
    for (const el of document.body.querySelectorAll('[data-cms]')) {
      const binding = bindingOf(el);
      bindings.set(`${binding.file}|${binding.sectionId}|${binding.path}`, binding);
    }
    return {
      url: location.href,
      file: document.body.dataset.cmsPageFile ?? null,
      seoFile: document.body.dataset.cmsSeoFile ?? null,
      sections: [...document.querySelectorAll<HTMLElement>('[data-cms-section]')].map(sectionInfo),
      bindings: [...bindings.values()],
    };
  };

  const sendPage = (force = false) => {
    const state = pageState();
    const serialized = JSON.stringify(state);
    if (!force && serialized === lastPage) return;
    lastPage = serialized;
    send('page', state);
  };

  const announce = () => {
    send('ready', { protocol: 1, url: location.href, title: document.title });
    sendPage(true);
  };

  /* ---------- labels, breadcrumb ---------- */

  function crumbs(section: HTMLElement | null, el: Element | null): Crumb[] {
    const path = el?.getAttribute('data-cms') ?? null;
    if (!section) {
      if (!el || !path) return [];
      const file = fileOf(el)?.split('/').pop()?.replace('.json', '') ?? 'page';
      const label = path.split('.').map((p) => (/^\d+$/.test(p) ? `#${Number(p) + 1}` : humanize(p))).join(' ');
      return [
        { label: humanize(file), sectionId: null, path: null },
        { label, sectionId: null, path },
      ];
    }
    const sectionId = section.dataset.cmsSection!;
    const def = blocks[section.dataset.cmsType!];
    const trail: Crumb[] = [{ label: def?.label ?? humanize(section.dataset.cmsType!), sectionId, path: null }];
    if (!path) return trail;

    const segments = path.split('.');
    let fields: FieldDef[] = def?.fields ?? [];
    for (let i = 1; i < segments.length; i++) {
      const field = fields.find((f) => f.name === segments[i]);
      const at = (end: number) => segments.slice(0, end + 1).join('.');
      if (field?.type === 'list' && i + 1 < segments.length) {
        const n = Number(segments[++i]);
        trail.push({ label: `${field.itemLabel ?? field.label} ${n + 1}`, sectionId, path: at(i) });
        fields = field.item ?? [];
      } else {
        trail.push({ label: field?.label ?? humanize(segments[i]!), sectionId, path: at(i) });
        fields = field?.fields ?? [];
      }
    }
    return trail;
  }

  const labelFor = (el: Element) => {
    const section = sectionOf(el);
    const bound = el.hasAttribute('data-cms') ? el : null;
    return crumbs(section, bound).at(-1)?.label ?? 'Element';
  };

  /* ---------- selection ---------- */

  const mark = (el: Element | null) => overlay.select(el ? { el, label: labelFor(el) } : null);

  function current(el: Element | null) {
    if (!el) return { attrs: {} };
    const attrs = Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]));
    const kind = el.getAttribute('data-cms-kind');
    return {
      ...(kind === 'text' ? { text: textOf(el) } : {}),
      ...(kind === 'link' ? { text: textOf(el.querySelector('[data-cms-text]') ?? el) } : {}),
      ...(kind === 'richtext' ? { html: el.innerHTML } : {}),
      ...(el.hasAttribute('href') ? { href: el.getAttribute('href') } : {}),
      ...(el.hasAttribute('src') ? { src: el.getAttribute('src') } : {}),
      ...(el.hasAttribute('alt') ? { alt: el.getAttribute('alt') } : {}),
      attrs,
    };
  }

  function userSelect(target: Element) {
    const bound = target.closest('[data-cms]');
    const section = sectionOf(target);
    const el = bound ?? section;
    mark(el);
    send('select', {
      binding: bound ? bindingOf(bound) : null,
      section: section ? sectionInfo(section) : null,
      current: current(el),
      breadcrumb: crumbs(section, bound),
    });
  }

  /** Prefer the copy that is on screen (header links exist for desktop and mobile). */
  const visible = (list: Element[]) => list.find((el) => el.getClientRects().length > 0) ?? list[0] ?? null;

  function adminSelect(sectionId: string | null, path?: string | null, file?: string | null) {
    let el: Element | null = sectionId ? sectionById(sectionId) : null;
    if (path) {
      const matches = ['data-cms', 'data-cms-list'].flatMap((a) => findBound(a, sectionId, path, file));
      // "props.items.2" addresses a list item.
      const item = /^(.*)\.(\d+)$/.exec(path);
      if (item) {
        for (const list of findBound('data-cms-list', sectionId, item[1]!, file)) {
          const child = list.querySelector(`:scope > [data-cms-item="${item[2]}"]`);
          if (child) matches.push(child as HTMLElement);
        }
      }
      el = visible(matches) ?? el;
    }
    for (let node = el; node; node = node.parentElement) if (node instanceof HTMLDetailsElement) node.open = true;
    mark(el);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ---------- inline editing ---------- */

  const inline = createInline((el, value) => {
    send('inline-change', { binding: bindingOf(el), value });
    overlay.refresh();
  });

  /* ---------- keyboard ---------- */

  // Focus sits in this frame after a click, so the editor never sees its shortcuts.
  document.addEventListener(
    'keydown',
    (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const save = modifier && key === 's';
      if (!save && (inline.current() || target?.closest('input, textarea, select, [contenteditable]'))) return;
      if (!save && !(modifier && (key === 'z' || key === 'd')) && !(!modifier && (key === 'Delete' || key === 'Escape'))) return;
      event.preventDefault();
      if (key === 'Escape') mark(null);
      send('key', { key, ctrl: modifier, shift: event.shiftKey });
    },
    true,
  );

  /* ---------- pointer events ---------- */

  const targetOf = (event: Event) => (event.target instanceof Element ? event.target : null);

  document.addEventListener(
    'click',
    (event) => {
      const target = targetOf(event);
      if (!target) return;
      if (inline.current()?.contains(target)) {
        event.preventDefault();
        return;
      }
      if (event.altKey) {
        const link = target.closest<HTMLAnchorElement>('a[href]');
        if (!link) return;
        // Browsers treat Alt+click as "download", so navigate here.
        event.preventDefault();
        send('navigate', { url: link.href });
        if (new URL(link.href).origin === location.origin) location.assign(link.href);
        return;
      }
      event.preventDefault();
      const details = target.closest('summary')?.parentElement;
      if (details instanceof HTMLDetailsElement && event.detail <= 1) details.open = !details.open;
      userSelect(target);
    },
    true,
  );
  document.addEventListener(
    'dblclick',
    (event) => {
      const el = targetOf(event)?.closest<HTMLElement>('[data-cms]');
      const kind = el?.getAttribute('data-cms-kind');
      if (!el || !inlineEnabled || event.altKey || (kind !== 'text' && kind !== 'richtext')) return;
      event.preventDefault();
      const details = el.closest('summary')?.parentElement;
      if (details instanceof HTMLDetailsElement) details.open = true;
      inline.start(el);
      mark(el);
    },
    true,
  );
  document.addEventListener('auxclick', (event) => targetOf(event)?.closest('a[href]') && event.preventDefault(), true);
  document.addEventListener('submit', (event) => event.preventDefault(), true);
  document.addEventListener('mouseover', (event) => {
    const el = targetOf(event)?.closest('[data-cms], [data-cms-section]');
    overlay.hover(el ? { el, label: labelFor(el) } : null);
  });
  document.documentElement.addEventListener('mouseleave', () => overlay.hover(null));

  /* ---------- admin -> page ---------- */

  interface Incoming {
    type: string;
    sectionId?: string | null;
    path?: string | null;
    /** optional: disambiguates bindings outside sections */
    file?: string | null;
    binding?: { file?: string | null; sectionId?: string | null; path: string };
    value?: unknown;
    attrs?: ElementOverride['attrs'];
    style?: object | null;
    index?: number;
    toIndex?: number;
    section?: Section;
    enabled?: boolean;
    /** apply-page */
    page?: Page;
    /** apply-file */
    data?: Record<string, unknown>;
  }

  async function handle(message: Incoming) {
    const sectionId = message.sectionId ?? null;
    switch (message.type) {
      case 'cms:hello':
        announce();
        break;
      case 'cms:select':
        adminSelect(sectionId, message.path, message.file);
        break;
      case 'cms:patch': {
        const binding = message.binding;
        if (!binding) break;
        await loadTemplates();
        patch(binding.sectionId ?? null, binding.path, binding.file ?? null, message.value, context);
        break;
      }
      case 'cms:patch-attrs':
        if (message.path) findBound('data-cms', sectionId, message.path, message.file).forEach((el) => patchAttrs(el, message.attrs));
        break;
      case 'cms:patch-style':
        if (message.path) {
          findBound('data-cms', sectionId, message.path, message.file).forEach((el) => patchElementStyle(el, message.style));
        } else if (sectionId) {
          const section = sectionById(sectionId);
          if (section) patchSectionStyle(section, message.style);
        }
        break;
      case 'cms:insert-section':
        if (message.section) await insertSection(message.index ?? Number.MAX_SAFE_INTEGER, message.section);
        break;
      case 'cms:move-section':
        if (sectionId) moveSection(sectionId, message.toIndex ?? 0);
        break;
      case 'cms:remove-section':
        if (sectionId) removeSection(sectionId);
        break;
      case 'cms:apply-page':
        if (message.file && message.page) {
          // The draft wins over anything half typed in the page.
          inline.cancel();
          await applyPage(message.file, message.page);
          sendPage(true);
        }
        break;
      case 'cms:apply-file':
        if (message.file && message.data) {
          inline.cancel();
          await loadTemplates();
          applyFile(message.file, message.data, context);
          sendPage(true);
        }
        break;
      case 'cms:set-inline':
        inlineEnabled = message.enabled !== false;
        if (!inlineEnabled) inline.finish();
        break;
      case 'cms:reload':
        location.reload();
        break;
    }
    overlay.refresh();
  }

  // One at a time, in order: insert-section is asynchronous.
  let queue = Promise.resolve();
  window.addEventListener('message', (event: MessageEvent<Incoming>) => {
    if (event.source !== window.parent || !allowed.has(event.origin)) return;
    if (typeof event.data?.type !== 'string' || !event.data.type.startsWith('cms:')) return;
    parentOrigin = event.origin;
    queue = queue.then(() => handle(event.data)).catch((error: unknown) => console.warn('[cms]', error));
  });

  /* ---------- start ---------- */

  let timer = 0;
  new MutationObserver(() => {
    overlay.refresh();
    clearTimeout(timer);
    timer = window.setTimeout(() => sendPage(), 300);
  }).observe(document.body, { childList: true, subtree: true, attributes: true });

  void loadTemplates();
  void fetch('/_cms/manifest.json')
    .then((response) => response.json())
    .then((manifest: { blocks: BlockDef[] }) => {
      blocks = Object.fromEntries(manifest.blocks.map((def) => [def.type, def]));
    })
    .catch(() => console.warn('[cms] manifest unavailable'));

  announce();
}
