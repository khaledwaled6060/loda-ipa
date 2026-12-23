/**
 * أدوات DOM صغيرة وآمنة: إنشاء العقد عبر textContent وسمات صريحة فقط،
 * دون حقن HTML قادم من الكتالوج.
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const FALLBACK_ICON = '../catalog/assets/loda-icon.png';

export function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/**
 * h('div', { class: 'x', text: '…', attrs: { … }, dataset: { … }, on: { click } }, [children])
 */
export function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'dataset') {
      for (const [dataKey, dataValue] of Object.entries(value)) {
        if (dataValue !== null && dataValue !== undefined) node.dataset[dataKey] = String(dataValue);
      }
    } else if (key === 'attrs') {
      for (const [attrKey, attrValue] of Object.entries(value)) {
        if (attrValue === null || attrValue === undefined || attrValue === false) continue;
        node.setAttribute(attrKey, attrValue === true ? '' : String(attrValue));
      }
    } else if (key === 'on') {
      for (const [eventName, handler] of Object.entries(value)) {
        if (typeof handler === 'function') node.addEventListener(eventName, handler);
      }
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  appendChildren(node, children);
  return node;
}

export function icon(name, extraClass = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', extraClass ? `icon ${extraClass}` : 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/**
 * صورة أيقونة مع بديل محلي عند فشل التحميل (مرة واحدة فقط).
 */
export function appIcon(src, { alt = '', className = '', width, height, loading = 'lazy' } = {}) {
  const fallback = FALLBACK_ICON;
  const safeSrc = typeof src === 'string' && src.trim() ? src : fallback;
  const img = document.createElement('img');
  img.className = className;
  img.alt = alt;
  img.decoding = 'async';
  if (loading) img.loading = loading;
  if (width) img.setAttribute('width', String(width));
  if (height) img.setAttribute('height', String(height));
  img.src = safeSrc;
  img.addEventListener(
    'error',
    () => {
      if (!img.src.endsWith('loda-icon.png')) img.src = fallback;
    },
    { once: true },
  );
  return img;
}
