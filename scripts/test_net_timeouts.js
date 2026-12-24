#!/usr/bin/env node
// Every network request of the page and of sw.js has a time limit, and running out of time looks like a network failure.
// Run: node scripts/test_net_timeouts.js (no network: fetch and the timers are stand-ins)
const fs = require('fs'), path = require('path'), vm = require('vm');
const { checker, REPO } = require('./lib/testkit');
const t = checker();
const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');

// A context whose fetch never answers unless its signal aborts; timers are only recorded.
function sandbox(extra) {
  const timers = [], calls = [];
  const fetch = (u, o) => {
    calls.push({ u: u.url || u, o: o || {} });
    return new Promise((_, no) => { const s = o && o.signal; if (s) s.addEventListener('abort', () => no(s.reason)); });
  };
  const c = { console, AbortController, TypeError, URL, fetch, Event: function () {}, setTimeout: (f, ms) => timers.push({ f, ms }), clearTimeout() {}, ...extra };
  return { c: vm.createContext(c), timers, calls };
}
const run = async (name, start, s, ms) => {
  const n = s.timers.length, p = start();
  let out = 'pending'; p.then(() => { out = 'answered'; }, e => { out = e; });
  const own = s.timers.slice(n);
  t.eq(name + ': limit', own.map(x => x.ms), [ms]);
  own.forEach(x => x.f());
  await new Promise(r => setImmediate(r));
  return out;
};

(async () => {
  // ---- the page
  const s = sandbox();
  s.c.window = { fetch: s.c.fetch, dispatchEvent() {} };
  vm.runInContext(read('pokemon-mechanics.js'), s.c);
  const f = (u, o) => () => s.c.window.fetch(u, o);
  const R = 'https://raw.githubusercontent.com/o/r/main/data/';
  for (const [name, url, ms] of [['feed', 'data/feed.json?t=1', 3e4], ['workflow dispatch', 'https://api.github.com/repos/o/r/actions/workflows/x/dispatches', 3e4],
    ['push worker', 'https://w.example.workers.dev/subscribe', 3e4], ['video import', R + 'pokemon_import.json?t=1', 12e4], ['appraisal import', R + 'appraisal_import.json?t=1', 12e4], ['grid import', R + 'grid_import.json?t=1', 12e4]]) {
    const e = await run(name, f(url, { method: 'GET' }), s, ms);
    t.eq(name + ': fails as the network does', [e.name, e.message], ['TypeError', 'Failed to fetch']);
    t.eq(name + ': keeps its options', s.calls[s.calls.length - 1].o.method, 'GET');
  }
  const before = s.timers.length, own = new AbortController().signal;
  f('data/x.json', { signal: own })(); f('https://firestore.googleapis.com/x')();
  t.eq('a caller with its own signal and Firebase are left alone', [s.timers.length - before, s.calls.slice(-2).map(c => c.o.signal === own)], [0, [true, false]]);

  // ---- sw.js
  const w = sandbox({ Response: function () {}, caches: { match: () => Promise.resolve(undefined), open: () => Promise.resolve({ put: () => Promise.resolve() }) } });
  const on = {};
  w.c.self = { location: { origin: 'https://a.test' }, addEventListener: (k, h) => { on[k] = h; } };
  w.c.Request = function (url, o) { this.url = url; this.signal = o.signal; };
  vm.runInContext(read('sw.js'), w.c);
  for (const [name, p, ms] of [['sw sprite', 'sprites/1.png', 3e4], ['sw font', 'app-fonts.js', 12e4]]) {
    let got; on.fetch({ request: { url: 'https://a.test/' + p, method: 'GET' }, respondWith: x => { got = x; }, waitUntil() {} });
    await new Promise(r => setImmediate(r));   // the cache lookup comes first
    const x = w.timers[w.timers.length - 1];
    t.eq(name + ': limit', x && x.ms, ms);
    let failed = false; got.catch(() => { failed = true; }); if (x) x.f();
    await new Promise(r => setImmediate(r));
    t.ok(name + ': gives up', failed);
  }
  await run('sw network-first', () => w.c.fetchShell({ url: 'https://a.test/index.html' }), w, 12e4);
  let added; on.install({ waitUntil: p => p.catch(() => {}) });
  w.c.caches.open = () => Promise.resolve({ addAll: l => { added = l; return new Promise(() => {}); } });
  on.install({ waitUntil() {} });
  await new Promise(r => setImmediate(r));
  t.ok('sw install requests can be aborted', !!added && added.every(q => q.signal));

  // ---- the sign-in SDK is a script tag, not a fetch
  t.ok('the Firebase SDK script gives up too', /setTimeout\(s\.onerror, 6e4\)/.test(read('Scout Dashboard.dc.html')));
  t.exit();
})();
