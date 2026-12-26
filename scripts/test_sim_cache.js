#!/usr/bin/env node
/**
 * test_sim_cache.js - battle simulations kept on the device across launches must equal a fresh compute, and be redone on any doubt
 * (another version or game data, a changed Pokemon, an entry that does not check out). Also: the app's "Opened in" line, and
 * events fetched earlier are never replaced by older ones. Runs the real index.html over http in headless Chromium.
 * USAGE: node scripts/test_sim_cache.js
 */
const fs = require('fs');
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker, serveRepo } = require('./lib/testkit');

const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const feed = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ui_feed.json')));
const t = checker();

(async () => {
  const server = await serveRepo({ noStore: true });
  const served = { feed };
  const s = await session({ url: 'http://127.0.0.1:' + server.address().port + '/index.html', pinTiers: false, blockServiceWorkers: true });
  await s.page.route('**/data/feed.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(served.feed) }));
  await s.page.route(/raw\.githubusercontent/, r => r.abort());
  await s.load(CSV);
  const ready = () => s.page.waitForFunction(() => { const l = window.__qaFindLogic(); return !!l && !!l.state.lazyMech && (l.state.roster || []).length > 10; }, null, { timeout: 30000, polling: 100 });
  await ready();

  // Every roster row in both leagues. fresh: without the kept results. -> { out, sims: simulations run }
  const compute = fresh => s.logic((l, f) => {
    const kept = window.ScoutSims, m = l.mechanics, sim = m.pvpSimulate;
    let sims = 0;
    m.pvpSimulate = (...a) => { sims++; return sim(...a); };
    if (f) window.ScoutSims = undefined;
    l._simMuCache = new Map();
    const out = [];
    l.effectiveRosterForMatch().forEach(p => ['great', 'ultra'].forEach(lg => {
      const r = l.pvpSimMu(p, lg);
      out.push(r && [p.idx, lg, r.rows, r.counters, r.matchups]);
    }));
    window.ScoutSims = kept; m.pvpSimulate = sim;
    return { out: JSON.stringify(out), sims, simulated: out.filter(Boolean).length };
  }, fresh);
  const kept = () => s.page.evaluate(() => new Promise(ok => {
    const q = indexedDB.open('scout-sims', 1);
    q.onsuccess = () => { const g = q.result.transaction('c').objectStore('c').get('sims'); g.onsuccess = () => { q.result.close(); ok(g.result ? { stamp: g.result.stamp, n: g.result.rows.length } : null); }; };
  }));
  const tamper = how => s.page.evaluate(h => new Promise(ok => {
    const q = indexedDB.open('scout-sims', 1);
    q.onsuccess = () => {
      const st = q.result.transaction('c', 'readwrite').objectStore('c'), g = st.get('sims');
      g.onsuccess = () => {
        const v = g.result;
        v.rows.forEach(row => { if (h === 'short') row[1] = row[1].slice(2); else row[1] = row[1].map(n => n + 1); });
        if (h === 'stamp') v.stamp = 'an older version';
        st.put(v, 'sims').onsuccess = () => { q.result.close(); ok(); };
      };
    };
  }), how);
  const relaunch = async () => { await s.page.reload({ waitUntil: 'load' }); await ready(); await s.page.waitForTimeout(500); };

  const fresh = await compute(true);
  t.ok('setup: the fixture roster is simulated', fresh.simulated > 20 && fresh.sims > 1000, fresh);
  await s.logic(() => window.ScoutSimsClear());
  await s.page.waitForTimeout(300);
  t.ok('computed and kept: equal to a fresh compute', (await compute()).out === fresh.out);
  await s.page.waitForTimeout(3500);
  const stored = await kept();
  t.ok('written to the device under the version stamp', !!stored && stored.n > 20 && stored.stamp === await s.page.evaluate(() => window.PokemonLazyStamp), stored);

  await relaunch();
  let r = await compute();
  t.ok('after a relaunch: equal to a fresh compute', r.out === fresh.out);
  t.ok('and next to nothing is simulated again', r.sims <= 2 * 60, r.sims);

  for (const [how, what] of [['stamp', 'another version or game data'], ['short', 'entries of the wrong shape'], ['values', 'entries that do not check out']]) {
    await s.page.waitForTimeout(2500);
    await tamper(how);
    await relaunch();
    r = await compute();
    t.ok(what + ': simulated again, equal to a fresh compute', r.out === fresh.out && r.sims > 500, r.sims);
    await s.page.waitForTimeout(2500);
  }

  // A changed Pokemon: only that one is simulated again, and nothing old is shown for it.
  await relaunch();
  await s.logic(l => { const p = l.effectiveRosterForMatch().find(x => x.name === 'Azumarill'); l.patchMons({ [p.idx]: { atkIV: 0, defIV: 15, staIV: 15 } }); });
  await s.page.waitForTimeout(500);
  const now = await compute(true);
  r = await compute();
  t.ok('after an edit: equal to a fresh compute', now.out !== fresh.out && r.out === now.out);
  t.ok('and only the changed one was simulated', r.sims <= 6 * 60, r.sims);

  await s.go('HOME');
  await s.page.waitForTimeout(500);
  const line = await s.page.locator('[data-open-line]').innerText();
  t.ok('Settings shows how long the app took to open and how old the kept data is', /Opened in \d+\.\d s\. Kept for use with no signal: events of .*\d{4}, .*Max data/.test(line), line);

  const at = () => s.logic(l => (l.state.feed || {}).fetchedAt);
  const newest = await at();
  served.feed = { ...feed, fetchedAt: '2020-01-01T00:00:00Z' };
  await s.ctx.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true }; });   // the installed app, with its own older copy
  await relaunch();
  await s.page.waitForTimeout(500);
  t.eq('older events never replace the ones kept', await at(), newest);

  t.eq('no page errors', s.errors, []);
  await close();
  server.close();
  t.exit();
})().catch(async e => { console.error(e); await close(); process.exit(1); });
