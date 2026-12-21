#!/usr/bin/env node
// sw.js install and activate, run in a Node vm with a fake cache (no browser, no network):
//   - install must FAIL when a required shell file cannot be fetched (so an old working worker and cache are kept),
//   - activate must not delete the old caches unless the new cache holds index.html,
//   - cache-busted data feeds (data/x.json?t=...) are not stored by the network-first path.
// Run: node scripts/test_sw_install.mjs   (SW_FILE=path overrides the worker source)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(process.env.SW_FILE || path.join(here, '..', 'sw.js'), 'utf8');
let fail = 0;
const check = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a !== b) { fail++; console.log('FAIL', name, '\n  got ', a, '\n  want', b); } };
const K = 'https://app.example.test/scout/';
const norm = u => new URL(typeof u === 'string' ? u : u.url, K).href;

// broken: set of absolute urls whose fetch fails. stores: name -> Map(url -> body). newName: the worker's own cache name.
function scope(broken = new Set(), stores = {}) {
  const L = {}, puts = [], deleted = [];
  const self = { location: new URL(K + 'sw.js'), registration: { scope: K }, clients: { claim: async () => {} }, skipWaiting: async () => {}, addEventListener: (t, f) => { L[t] = f; } };
  const fetchOk = async u => { const a = norm(u); if (broken.has(a)) throw new Error('network'); return { ok: true, type: 'basic', body: 'B:' + a, clone() { return this; } }; };
  const mk = name => {
    const st = stores[name] || (stores[name] = new Map());
    return {
      add: async u => { const r = await fetchOk(u); st.set(norm(u), r.body); },
      addAll: async us => { const rs = []; for (const u of us) rs.push([u, await fetchOk(u)]); rs.forEach(([u, r]) => st.set(norm(u), r.body)); },
      put: async (r, resp) => { puts.push(norm(r)); st.set(norm(r), resp.body); },
      match: async u => st.has(norm(u)) ? { body: st.get(norm(u)) } : undefined
    };
  };
  const ctx = vm.createContext({
    self, URL, console, Response: class { constructor(b, o) { this.body = b; this.status = (o && o.status) || 200; } },
    caches: { open: async n => mk(n), keys: async () => Object.keys(stores), delete: async n => { deleted.push(n); delete stores[n]; return true; }, match: async r => { for (const n of Object.keys(stores)) if (stores[n].has(norm(r))) return { body: stores[n].get(norm(r)) }; } },
    fetch: r => fetchOk(r), setTimeout, clearTimeout
  });
  vm.runInContext(src, ctx);
  const name = vm.runInContext('CACHE_NAME', ctx);
  const run = async type => { let p; L[type]({ waitUntil: x => { p = x; } }); try { await p; return 'ok'; } catch (e) { return 'rejected'; } };
  return { run, stores, deleted, puts, name, fire: async rel => { let p; L.fetch({ request: { url: K + rel, method: 'GET', mode: 'cors', cache: 'default' }, respondWith: x => { p = x; }, waitUntil: () => {} }); return p; } };
}
const REQUIRED = ['', 'index.html', 'support.js', 'pokemon-mechanics.js', 'pokemon-lazy.js', 'manifest.json'];

{ // every required file fails in turn: the install is rejected
  for (const f of REQUIRED) {
    const s = scope(new Set([K + f]));
    check('install fails when ' + (f || './') + ' cannot be fetched', await s.run('install'), 'rejected');
  }
}
{ // all fine: install succeeds and holds the shell; a missing dc.html page or icon does not fail it
  const s = scope(new Set([K + 'Scout%20Dashboard.dc.html', K + 'icons/icon-512.png']));
  check('install succeeds with only best-effort files missing', await s.run('install'), 'ok');
  const st = [...s.stores[s.name].keys()].map(u => u.slice(K.length));
  check('the required shell is cached', REQUIRED.every(f => st.includes(f)), true);
}
{ // activate: old caches kept when the new cache has no index.html, dropped when it has
  const bad = scope(new Set(), { 'scout-old': new Map([[K + 'index.html', 'OLD']]) });
  check('activate runs', await bad.run('activate'), 'ok');
  check('activate keeps the old cache when the new one has no index.html', [bad.deleted, Object.keys(bad.stores).includes('scout-old')], [[], true]);
  const good = scope(new Set(), { 'scout-old': new Map([[K + 'index.html', 'OLD']]) });
  await good.run('install'); await good.run('activate');
  check('activate removes the old cache once the new one has the shell', [good.deleted, Object.keys(good.stores).includes('scout-old')], [['scout-old'], false]);
}
{ // network-first copies of cache-busted data feeds are not stored; other files still are
  const s = scope();
  await s.fire('data/meta_signals.json?t=123'); await s.fire('data/feed.json?x=1&t=9'); await s.fire('support.js'); await s.fire('data/meta_signals.json');
  await new Promise(r => setTimeout(r, 20));
  check('data/*.json?t= is not cached; plain files are', s.puts.map(u => u.slice(K.length)), ['support.js', 'data/meta_signals.json']);
}
if (fail) { console.log(fail + ' failed'); process.exit(1); }
console.log('sw install tests passed');
