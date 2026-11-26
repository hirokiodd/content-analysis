'use strict';
// Deliberately small DOM for controller smoke checks, not a rendering/browser substitute.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

module.exports = function workspace(options = {}) {
  const ids = new Map(), storage = new Map(Object.entries(options.storage || {}));
  const downloads = [], revoked = [], blobs = new Map();
  let document;
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {};
      this.value = ''; this.hidden = false; this.disabled = false; this.dataset = {}; this._text = '';
    }
    setAttribute(key, value) {
      this.attrs[key] = String(value);
      if (key === 'id') { this.id = String(value); ids.set(this.id, this); }
      if (key === 'value') this.value = String(value);
      if (key === 'hidden') this.hidden = true;
      if (key === 'disabled') this.disabled = true;
    }
    getAttribute(key) { return this.attrs[key]; }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
    appendChild(node) { this.children.push(node); node.parentNode = this; return node; }
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    emit(name, extra = {}) {
      const event = { target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
      for (const fn of this.listeners[name] || []) fn.call(this, event);
      return event;
    }
    click() { if (!this.disabled) { if (this.tagName === 'A') downloads.push({ ...this.attrs, blob: blobs.get(this.attrs.href) }); this.emit('click'); } }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); }
    querySelector(tag) { return descendants(this).find(n => n.tagName.toLowerCase() === tag) || null; }
    closest() { return ['INPUT', 'TEXTAREA', 'SELECT'].includes(this.tagName) || this.attrs.contenteditable === 'true' || this.attrs.role === 'textbox' ? this : null; }
  }
  function descendants(node) { return node.children.flatMap(child => [child, ...descendants(child)]); }
  document = new Element('document');
  document.body = new Element('body'); document.documentElement = new Element('html');
  document.createElement = tag => new Element(tag);
  document.getElementById = id => ids.get(id) || null;
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  for (const match of html.matchAll(/<(\w+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Element(match[1]);
    for (const attr of match[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(attr[1], attr[2] === undefined ? '' : attr[2]);
    document.body.appendChild(node);
    if (node.tagName === 'SELECT') {
      const tail = html.slice(match.index + match[0].length);
      const first = tail.slice(0, tail.indexOf('</select>')).match(/<option value="([^"]*)"/);
      if (first) node.value = first[1];
    }
  }
  class FileReader {
    readAsText(file) {
      if (file.fail) { this.onerror(); return; }
      this.result = file.text; this.onload();
    }
  }
  const localStorage = {
    getItem(key) { if (options.storageFails) throw Error('storage disabled'); return storage.get(key) || null; },
    setItem(key, value) { if (options.storageFails) throw Error('quota exceeded'); storage.set(key, value); }
  };
  const sandbox = { document, localStorage, FileReader, Blob,
    URL: { createObjectURL: blob => { const url = 'blob:smoke-' + blobs.size; blobs.set(url, blob); return url; }, revokeObjectURL: url => revoked.push(url) },
    setTimeout: fn => fn() };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of ['core.js', 'samples/demo.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox, { filename: file });
  }
  const id = value => document.getElementById(value);
  function change(key, value) { id(key).value = value; id(key).emit('change'); }
  function input(key, value) { id(key).value = value; id(key).emit('input'); }
  function submit(key) { id(key).emit('submit'); }
  function findButton(key, text) { return descendants(id(key)).find(n => n.tagName === 'BUTTON' && n.textContent === text); }
  function saved() { return JSON.parse(storage.get('qca.project.v1')); }
  return { id, document, storage, downloads, revoked, change, input, submit, findButton, saved, descendants };
};
