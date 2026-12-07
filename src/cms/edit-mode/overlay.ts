/** Hover and selection outlines, isolated from site CSS in a shadow root. */
const ACCENT = '#7c3aed';

const CSS_TEXT = `
:host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
.box { position: fixed; box-sizing: border-box; display: none; border: 2px dashed ${ACCENT}; border-radius: 3px; }
.box.selected { border-style: solid; box-shadow: 0 0 0 3px rgba(124, 58, 237, .18); }
.label { position: absolute; left: -2px; bottom: 100%; max-width: 260px; padding: 2px 7px; overflow: hidden;
  white-space: nowrap; text-overflow: ellipsis; border-radius: 4px 4px 0 0; background: ${ACCENT}; color: #fff;
  font: 600 11px/16px system-ui, sans-serif; }
.box.inside .label { bottom: auto; top: 0; left: 0; border-radius: 0 0 4px 0; }
`;

export interface Target {
  el: Element;
  label: string;
}

export function createOverlay() {
  const host = document.createElement('div');
  host.id = 'cms-overlay';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS_TEXT;
  root.append(style);

  const box = (name: string) => {
    const el = document.createElement('div');
    el.className = `box ${name}`;
    const label = document.createElement('span');
    label.className = 'label';
    el.append(label);
    root.append(el);
    return { el, label, target: null as Target | null };
  };
  const hover = box('hover');
  const selected = box('selected');
  // Outside <body>, so the overlay never counts as a content change.
  document.documentElement.append(host);

  const draw = (item: ReturnType<typeof box>) => {
    const target = item.target;
    const rect = target?.el.isConnected ? target.el.getBoundingClientRect() : null;
    if (!target || !rect || (!rect.width && !rect.height)) {
      item.el.style.display = 'none';
      return;
    }
    Object.assign(item.el.style, {
      display: 'block',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    item.el.classList.toggle('inside', rect.top < 20);
    item.label.textContent = target.label;
  };

  let frame = 0;
  const refresh = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      if (hover.target?.el === selected.target?.el) hover.el.style.display = 'none';
      else draw(hover);
      draw(selected);
    });
  };
  addEventListener('scroll', refresh, { capture: true, passive: true });
  addEventListener('resize', refresh);
  addEventListener('load', refresh, true);
  addEventListener('transitionend', refresh, true);
  new ResizeObserver(refresh).observe(document.body);

  return {
    hover(target: Target | null) {
      hover.target = target;
      refresh();
    },
    select(target: Target | null) {
      selected.target = target;
      refresh();
    },
    refresh,
  };
}
