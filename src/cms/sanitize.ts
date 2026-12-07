/**
 * Tiny rich text allow-list. Works on strings, so the build and the edit runtime
 * share it. Output is always well formed: only the tags below, balanced.
 */
const ALLOWED = new Set(['p', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'br', 'h3', 'h4']);
const ALIASES: Record<string, string> = { b: 'strong', i: 'em', h1: 'h3', h2: 'h3', h5: 'h4', h6: 'h4' };
/** Removed together with their content. */
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'head', 'title', 'textarea', 'select']);

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n' };

const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);?/gi, (match, entity: string) => {
    if (entity[0] !== '#') return NAMED[entity.toLowerCase()] ?? match;
    const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

const escapeText = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string) => escapeText(s.replace(/&/g, '&amp;').replace(/"/g, '&quot;'));

function anchorAttrs(source: string): string {
  const found: Record<string, string> = {};
  for (const m of source.matchAll(/([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = m[1]!.toLowerCase();
    if (['href', 'title', 'target', 'rel'].includes(name)) found[name] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  if (found.href !== undefined) {
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(found.href.replace(/[\u0000- ]/g, ''))?.[1]?.toLowerCase();
    if (scheme && !['http', 'https', 'mailto', 'tel'].includes(scheme)) delete found.href;
  }
  if (found.target === '_blank' && !found.rel) found.rel = 'noopener noreferrer';
  return Object.entries(found)
    .map(([name, value]) => ` ${name}="${escapeAttr(value)}"`)
    .join('');
}

export function sanitizeRichText(html: unknown): string {
  const input = typeof html === 'string' ? html : '';
  const stack: string[] = [];
  let out = '';
  let last = 0;
  let dropping: string | null = null;

  for (const match of input.matchAll(TOKEN)) {
    const [token, closing, rawName, rest = ''] = match;
    if (!dropping) out += escapeText(input.slice(last, match.index));
    last = match.index + token.length;
    if (!rawName) continue;

    const lower = rawName.toLowerCase();
    if (dropping) {
      if (closing && lower === dropping) dropping = null;
      continue;
    }
    if (DROP.has(lower)) {
      if (!closing && !rest.trim().endsWith('/')) dropping = lower;
      continue;
    }
    const name = ALIASES[lower] ?? lower;
    if (!ALLOWED.has(name)) continue;
    if (name === 'br') {
      out += '<br>';
    } else if (!closing) {
      out += `<${name}${name === 'a' ? anchorAttrs(rest) : ''}>`;
      stack.push(name);
    } else if (stack.includes(name)) {
      let open: string;
      do {
        open = stack.pop()!;
        out += `</${open}>`;
      } while (open !== name);
    }
  }
  if (!dropping) out += escapeText(input.slice(last));
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}
