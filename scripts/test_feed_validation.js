#!/usr/bin/env node
/**
 * test_feed_validation.js - the events feed is checked element by element, so one bad entry (cached or fetched) cannot crash the page.
 * Before: validFeed looked only at the lists and each cup window, so events:[null] or a window with leagues:[null] passed, was cached on the
 * device, and crashed the Today and PvP renders on every launch.
 *   V1 validFeed refuses events / windows / leagues that are not objects   V2 cleanFeed drops only the bad entries
 *   V3 loadFeed with a bad cached copy and a bad fetched copy: no throw, the good entries are kept, the cache is rewritten clean
 *   V4 the Today card says "Feed not loaded" when there is no feed or an empty one
 * USAGE: node scripts/test_feed_validation.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const feed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'feed.json'), 'utf8'));
const store = {};
const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
let fetchBody = null;
const fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(JSON.stringify(fetchBody))) });
const App = makeClass(SRC, ['validFeed', 'cleanFeed', 'loadFeed'], { localStorage, fetch, Date });
const mk = () => { const a = new App(); a.state = { feed: null, feedFailed: false }; a.setState = function (u) { Object.assign(this.state, u); }; a.promoLoad = () => {}; return a; };
const settle = () => new Promise(r => setTimeout(r, 30));
const good = () => JSON.parse(JSON.stringify(feed));

(async () => { try {
  const a = mk();
  t.ok('V1 the real feed is valid', a.validFeed(good()));
  const cases = {
    'events:[null]': f => { f.events = [null]; },
    'events:[1,"x",[]]': f => { f.events = [1, 'x', []]; },
    'gbl:[null]': f => { f.gbl = [null]; },
    'gbl window leagues:[null]': f => { f.gbl[0].leagues = [null]; },
    'gbl window leagues:[1]': f => { f.gbl[0].leagues = [1]; },
    'a good event then null': f => { f.events = [f.events[0], null]; }
  };
  Object.keys(cases).forEach(k => { const f = good(); cases[k](f); t.eq('V1 ' + k + ' is not valid as it stands', a.validFeed(f), false); });
  // V2
  Object.keys(cases).forEach(k => {
    const f = good(); cases[k](f);
    const c = a.cleanFeed(f);
    t.ok('V2 ' + k + ' cleans to a valid feed', !!c && a.validFeed(c));
  });
  { const f = good(); f.events = [f.events[0], null, 3, f.events[1]]; const c = a.cleanFeed(f);
    t.eq('V2 only the bad events are dropped', c.events.map(e => e.id), [feed.events[0].id, feed.events[1].id]);
    t.eq('V2 the other parts are kept', [c.gbl.length, c.fetchedAt], [feed.gbl.length, feed.fetchedAt]); }
  { const f = good(); f.gbl[0].leagues = [null, f.gbl[0].leagues[0]]; const c = a.cleanFeed(f);
    t.eq('V2 only the bad leagues are dropped', c.gbl[0].leagues.length, 1); }
  t.eq('V2 a feed that is not an object, or lacks the lists, is null', [a.cleanFeed(null), a.cleanFeed('x'), a.cleanFeed({ events: [] }), a.cleanFeed([])], [null, null, null, null]);
  // V3
  for (const k of ['events:[null]', 'gbl window leagues:[null]', 'a good event then null']) {
    const b = mk(); Object.keys(store).forEach(x => delete store[x]);
    const bad = good(); cases[k](bad);
    store['scout.feed.v1'] = JSON.stringify(bad); fetchBody = bad;
    let threw = null;
    try { b.loadFeed(); await settle(); } catch (e) { threw = e; }
    t.ok('V3 ' + k + ': loadFeed does not throw', !threw, threw && threw.message);
    t.ok('V3 ' + k + ': the feed on screen is valid', b.validFeed(b.state.feed));
    const kept = JSON.parse(store['scout.feed.v1'] || 'null');
    t.ok('V3 ' + k + ': the copy kept on the device is clean', !!kept && b.validFeed(kept));
  }
  // V4: the note
  t.ok('V4 the Today card has a "Feed not loaded" note', /data-feed-missing/.test(SRC) && /Feed not loaded/.test(SRC.slice(SRC.indexOf('data-feed-missing'), SRC.indexOf('data-feed-missing') + 400)));
  t.ok('V4 it shows when the feed is missing or empty', /feedMissing: \(\(\) => \{[^}]*validFeed\(f\) \? !f\.events\.length && !f\.gbl\.length : !!this\.state\.feedFailed/.test(SRC));
  t.ok('V4 a failed load sets feedFailed', /feedFailed: true/.test(SRC) && /feedFailed: false/.test(SRC));
  } catch (e) { t.ok('the checks ran without error', false, e.message); }
  t.exit();
})();
