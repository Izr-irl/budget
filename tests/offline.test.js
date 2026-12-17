import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
function worker(scope = 'https://example.test/Budget/') {
  const listeners = {};
  const deleted = [];
  const cached = new Map();
  const added = [];
  let fetched = 0;
  let claimed = 0;
  let skipped = 0;
  const requests = [];
  const cache = {
    addAll: async assets => {
      requests.push(...assets);
      added.push(...assets.map(asset => typeof asset === 'string' ? asset : asset.url));
    },
    match: async request => cached.get(typeof request === 'string' ? request : request.url)
  };
  const context = {
    URL, Request, Response,
    self: { registration: { scope }, location: { origin: new URL(scope).origin }, clients: { claim: async () => claimed++ }, skipWaiting: () => skipped++, addEventListener: (name, listener) => { listeners[name] = listener; } },
    caches: { open: async () => cache, keys: async () => [`budget-v2-${encodeURIComponent(scope)}-old`, `budget-v2-${encodeURIComponent(scope)}-r51`, 'another-app-cache', 'budget-app-cache-v1'], delete: async key => deleted.push(key) },
    fetch: async () => { fetched++; throw new Error('Offline'); }
  };
  vm.runInNewContext(source, context);
  return { listeners, deleted, cached, added, requests, get fetched() { return fetched; }, get claimed() { return claimed; }, get skipped() { return skipped; } };
}
test('a new offline release bypasses fresh HTTP cache entries from the previous release', async () => {
  const w = worker();
  let pending;
  w.listeners.install({ waitUntil: promise => pending = promise });
  await pending;
  assert.ok(w.added.includes('https://example.test/Budget/'));
  assert.ok(w.added.includes('https://example.test/Budget/index.html'));
  for (const request of w.requests) assert.equal(request.cache, 'reload', request.url);
});
test('all shell assets cache under the deployment subfolder and exist on disk', async () => {
  const w = worker();
  let pending;
  w.listeners.install({ waitUntil: promise => pending = promise });
  await pending;
  assert.ok(w.added.length >= 10);
  for (const asset of w.added) {
    assert.ok(asset.startsWith('https://example.test/Budget/'));
    const relative = new URL(asset).pathname.replace('/Budget/', '') || 'index.html';
    await access(new URL(`../${relative}`, import.meta.url));
  }
});
test('worker waits for the application to request activation', async () => {
  const w = worker();
  let pending;
  const waitUntil = promise => { pending = promise; };
  w.listeners.install({ waitUntil });
  await pending;
  assert.equal(w.skipped, 0);
  w.listeners.message({ data: 'ACTIVATE', waitUntil });
  await pending;
  assert.equal(w.skipped, 1);
});

test('activation only deletes obsolete caches belonging to this Budget scope', async () => {
  const w = worker();
  let pending;
  w.listeners.activate({ waitUntil: promise => pending = promise });
  await pending;
  assert.deepEqual(w.deleted, [`budget-v2-${encodeURIComponent('https://example.test/Budget/')}-old`]);
  assert.equal(w.claimed, 1);
});
test('cached offline assets do not require a network request', async () => {
  const w = worker();
  const response = new Response('stylesheet');
  w.cached.set('https://example.test/Budget/app.css', response);
  let pending;
  w.listeners.fetch({request:{url:'https://example.test/Budget/app.css',method:'GET',mode:'cors'}, respondWith: promise => pending = promise});
  assert.equal(await (await pending).text(), 'stylesheet');
  assert.equal(w.fetched, 0);
});
test('offline navigation falls back to the scoped index', async () => {
  const w = worker();
  w.cached.set('https://example.test/Budget/index.html', new Response('app shell'));
  let pending;
  w.listeners.fetch({request:{url:'https://example.test/Budget/unknown',method:'GET',mode:'navigate'}, respondWith: promise => pending = promise});
  assert.equal(await (await pending).text(), 'app shell');
});
test('unrelated origins, paths, and non-GET traffic are left alone', () => {
  const w = worker();
  for (const [url, method] of [['https://external.test/a','GET'],['https://example.test/Other/app.css','GET'],['https://example.test/Budget/api','POST']]) {
    w.listeners.fetch({request:{url,method},respondWith:()=>assert.fail('Unrelated request intercepted')});
  }
});
test('manifest starts inside the app folder and all icons exist', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  for (const icon of manifest.icons) await access(new URL(`../${icon.src}`, import.meta.url));
});

test('every application module is cached offline and included by the deployment installer', async () => {
  const w = worker();
  let pending;
  w.listeners.install({waitUntil: promise => pending = promise});
  await pending;
  const installer = await readFile(new URL('../scripts/install-v2.ps1', import.meta.url), 'utf8');
  const scope = 'https://example.test/Budget/';
  const modules = [new URL('app.js', scope).href];
  const css = await readFile(new URL('../app.css', import.meta.url), 'utf8');
  for (const [, font] of css.matchAll(/url\(["']?([^"')]+\.woff2)/g)) {
    assert.ok(w.added.includes(new URL(font, scope).href), font + ' is missing from the offline cache');
  }
  const visited = new Set();
  while (modules.length) {
    const url = modules.pop();
    if (visited.has(url)) continue;
    visited.add(url);
    const relative = url.slice(scope.length);
    assert.ok(w.added.includes(url), relative + ' is missing from the offline cache');
    assert.ok(installer.includes("'" + relative + "'"), relative + ' is missing from deployment');
    const code = await readFile(new URL('../' + relative, import.meta.url), 'utf8');
    for (const match of code.matchAll(/import\s+(?:[^'";]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
      modules.push(new URL(match[1], url).href);
    }
  }
  for (const asset of w.added) {
    const relative = asset.slice(scope.length) || 'index.html';
    assert.ok(installer.includes("'" + relative + "'"), relative + ' is missing from deployment');
  }
});
