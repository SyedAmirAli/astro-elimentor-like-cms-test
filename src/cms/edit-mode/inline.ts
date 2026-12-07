/** Typing directly in the page (text and rich text fields). */
import { sanitizeRichText } from '../sanitize.ts';
import { textOf } from './patch.ts';

export function createInline(onChange: (el: HTMLElement, value: string) => void) {
  let current: HTMLElement | null = null;
  let cleanup: ((report?: boolean) => void) | null = null;

  const valueOf = (el: HTMLElement) =>
    el.getAttribute('data-cms-kind') === 'richtext' ? sanitizeRichText(el.innerHTML) : textOf(el);

  function insert(el: HTMLElement, content: string | Node) {
    const selection = getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return;
    range.deleteContents();
    const node = typeof content === 'string' ? document.createTextNode(content) : content;
    const last = node instanceof DocumentFragment ? node.lastChild : node;
    range.insertNode(node);
    if (last) {
      range.setStartAfter(last);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function finish() {
    cleanup?.();
  }

  /** Stops editing without reporting the text typed since the last report. */
  function cancel() {
    cleanup?.(false);
  }

  function start(el: HTMLElement) {
    if (current === el) return;
    finish();
    const rich = el.getAttribute('data-cms-kind') === 'richtext';
    const initial = valueOf(el);
    let sent = initial;
    let timer = 0;
    const controller = new AbortController();
    const { signal } = controller;

    const flush = () => {
      clearTimeout(timer);
      const value = valueOf(el);
      if (value !== sent) {
        sent = value;
        onChange(el, value);
      }
    };

    el.setAttribute('contenteditable', rich ? 'true' : 'plaintext-only');
    // Deprecated, but still the only way to make Enter create <p> instead of <div>.
    const legacy = document as unknown as { execCommand(command: string, ui: boolean, value: string): boolean };
    if (rich) legacy.execCommand('defaultParagraphSeparator', false, 'p');

    el.addEventListener(
      'input',
      () => {
        clearTimeout(timer);
        timer = window.setTimeout(flush, 150);
      },
      { signal },
    );
    el.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' || (event.key === 'Enter' && !rich)) {
          event.preventDefault();
          el.blur();
        } else if (event.key === ' ' && el.closest('summary')) {
          // Space would toggle the surrounding <details> instead of typing.
          event.preventDefault();
          insert(el, ' ');
        }
      },
      { signal },
    );
    el.addEventListener(
      'paste',
      (event) => {
        event.preventDefault();
        const text = event.clipboardData?.getData('text/plain') ?? '';
        const html = rich ? event.clipboardData?.getData('text/html') : '';
        if (!rich) return insert(el, text.replace(/\s*\n\s*/g, ' '));
        if (!html) return insert(el, text);
        const holder = document.createElement('template');
        holder.innerHTML = sanitizeRichText(html);
        insert(el, holder.content);
      },
      { signal },
    );
    el.addEventListener('drop', (event) => event.preventDefault(), { signal });
    el.addEventListener('blur', () => finish(), { signal });

    cleanup = (report = true) => {
      cleanup = null;
      current = null;
      controller.abort();
      if (report) flush();
      else clearTimeout(timer);
      el.removeAttribute('contenteditable');
      if (!valueOf(el).trim()) el.hidden = true;
    };
    current = el;
    el.focus();
  }

  return { start, finish, cancel, current: () => current };
}
