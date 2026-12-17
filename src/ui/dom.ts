// A tiny DOM helper. Text always goes in as text nodes, never as HTML.
type Child = Node | string | number | false | null | undefined | Child[];
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v as EventListener);
    else if (k === 'style') el.style.cssText = String(v); // CSSOM: allowed by the CSP, unlike a style attribute
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  add(el, kids);
  return el;
}
function add(el: Element, kids: Child[]) {
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) add(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
export function clear(el: Element) { while (el.firstChild) el.firstChild.remove(); }

/** Simple YAML colouring: keys, strings, numbers, comments. Builds spans, no HTML strings. */
export function yaml(text: string, highlight?: string): HTMLElement {
  const pre = h('pre', { class: 'yaml' });
  for (const line of text.split('\n')) {
    const row = h('span', { class: `yl${highlight && line.includes(highlight) ? ' hl' : ''}` });
    const m = /^(\s*-?\s*)([\w./-]+:)?(.*)$/.exec(line)!;
    row.append(m[1]);
    if (m[2]) row.append(h('span', { class: 'yk' }, m[2]));
    const rest = m[3];
    if (/^\s*#/.test(rest)) row.append(h('span', { class: 'yc' }, rest));
    else if (/^\s*".*"$|^\s*[A-Za-z][\w./-]*$/.test(rest) && m[2]) row.append(h('span', { class: 'ys' }, rest));
    else if (/^\s*[\d.]+(m|Mi|Gi)?$/.test(rest)) row.append(h('span', { class: 'yn' }, rest));
    else row.append(rest);
    pre.append(row, '\n');
  }
  return pre;
}

export function shuffle<T>(a: T[], seed = Math.random()): T[] {
  const r = [...a]; let s = Math.floor(seed * 2 ** 31) || 1;
  for (let i = r.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) & 0x7fffffff; const j = s % (i + 1); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
