// A deliberately small DOM fixture for interaction tests. No browser, network,
// layout or Safari behavior is simulated; those still need device review.
export class Element {
  constructor(tag = '', attrs = {}) {
    this.tagName = tag;
    this.attributes = attrs;
    this.children = [];
    this.parentElement = null;
    this.listeners = {};
    this.dataset = {};
    this._text = '';
    this._value = attrs.value ?? '';
    this.hidden = 'hidden' in attrs;
    this.checked = 'checked' in attrs;
    this.open = false;
    this.disabled = 'disabled' in attrs;
    const styleValues = new Map();
    this.style = { setProperty: (name, value) => styleValues.set(name, value), getPropertyValue: name => styleValues.get(name) || '' };
    this.className = attrs.class || '';
    const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      add: value => { const set = classes(); set.add(value); this.className = [...set].join(' '); },
      remove: value => { const set = classes(); set.delete(value); this.className = [...set].join(' '); },
      toggle: (value, force) => { const set = classes(); const enabled = force ?? !set.has(value); if (enabled) set.add(value); else set.delete(value); this.className = [...set].join(' '); },
      contains: value => classes().has(value)
    };
  }
  get id() { return this.attributes.id; }
  set id(value) { this.attributes.id = value; }
  get value() { return this._value; }
  set value(value) { this._value = String(value); }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  append(...nodes) {
    for (const node of nodes) {
      if (node.tagName === '#fragment') { this.append(...[...node.children]); continue; }
      node.parentElement = this;
      this.children.push(node);
      if (this.tagName === 'select' && !this.value && node.tagName === 'option') this.value = node.value;
    }
  }
  replaceChildren(...nodes) { this.children = []; this._text = ''; this.append(...nodes); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); }
  get nextElementSibling() { const children = this.parentElement?.children || []; return children[children.indexOf(this) + 1]; }
  get previousElementSibling() { const children = this.parentElement?.children || []; return children[children.indexOf(this) - 1]; }
  matches(selector) {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    const match = selector.match(/^(\w+)(?::(checked))?(?:\[(\w+)(?:="([^"]*)")?\])?$/);
    if (!match || this.tagName !== match[1]) return false;
    if (match[2] && !this.checked) return false;
    if (match[3] === 'open' && !this.open) return false;
    if (match[3] && match[3] !== 'open' && this.attributes[match[3]] !== match[4]) return false;
    return true;
  }
  querySelectorAll(selector) {
    const result = [];
    for (const child of this.children) {
      if (child.matches(selector)) result.push(child);
      result.push(...child.querySelectorAll(selector));
    }
    return result;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) {
    const selectors = selector.split(',').map(value => value.trim());
    for (let node = this; node; node = node.parentElement) if (selectors.some(value => node.matches(value))) return node;
    return null;
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  async fire(name, extra = {}) {
    const event = { preventDefault() {}, stopPropagation() {}, target: this, ...extra };
    for (const callback of this.listeners[name] || []) await callback(event);
  }
  click() { return this.fire('click'); }
  focus() { this.focused = true; }
  scrollIntoView() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.fire('close'); }
  set innerHTML(html) { this.replaceChildren(...parse(html).children); }
}

export function parse(html) {
  const root = new Element('#fragment');
  const stack = [root];
  const voidTags = new Set(['meta', 'link', 'input', 'use', 'path', 'circle', 'br']);
  for (const token of html.matchAll(/<!--[\s\S]*?-->|<![^>]*>|<\/[^>]+>|<[^>]+>|[^<]+/g)) {
    const value = token[0];
    if (value.startsWith('<!')) continue;
    if (value.startsWith('</')) {
      const tag = value.slice(2, -1).trim();
      for (let index = stack.length - 1; index > 0; index--) if (stack[index].tagName === tag) { stack.length = index; break; }
    } else if (value.startsWith('<')) {
      const tag = value.match(/^<([\w-]+)/)?.[1];
      if (!tag) continue;
      const attrs = {};
      for (const attr of value.slice(tag.length + 1, -1).matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[attr[1]] = attr[2] ?? '';
      const element = new Element(tag, attrs);
      stack.at(-1).append(element);
      if (!voidTags.has(tag) && !value.endsWith('/>')) stack.push(element);
    } else {
      const text = new Element('#text');
      text.textContent = value;
      stack.at(-1).append(text);
    }
  }
  return root;
}

export function createDocument(html) {
  const document = parse(html);
  document.body = document.querySelector('body');
  document.documentElement = document.querySelector('html');
  document.createElement = tag => new Element(tag);
  document.createTextNode = value => { const node = new Element('#text'); node.textContent = value; return node; };
  document.createDocumentFragment = () => new Element('#fragment');
  document.getElementById = id => document.querySelector(`#${id}`);
  return document;
}
