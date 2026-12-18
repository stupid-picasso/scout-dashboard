#!/usr/bin/env node
/**
 * test_data_freshness.js - the app tells the owner, on screen, when the data behind its choices has gone stale.
 * 1. dataFreshness(now, { feedFetchedAt, tierAsOf, metaBuiltOn }) in pokemon-mechanics.js: per source { key, label, level, text }.
 *    Feed old past 12 h, stale past 48 h; PvPoke tiers old past 9 days, stale past 21; meta list old past 10, stale past 24.
 *    A missing or unreadable date is level 'unknown' (no alarm, no crash).
 * 2. Settings > Diagnostics always lists the three sources with their age.
 * 3. Today shows a one-line notice ONLY when a source is stale (not merely old): dismissible for the session, one tap opens the Diagnostics line.
 * 4. Real browser with a fake feed fetched 3 days ago (390 px, dark): the render count settles and nothing sets state while rendering.
 * USAGE: node scripts/test_data_freshness.js   (SHOT=<png path> saves a screenshot of Today with the notice)
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');   // with no roster Today shows only the import card (by design), so the browser checks use one
const t = checker();
const { m } = loadMechanicsContext();

const HOUR = 36e5, DAY = 864e5;
const NOW = Date.parse('2026-12-30T12:00:00Z');
const dayStr = n => new Date(NOW - n * DAY).toISOString().slice(0, 10);   // a date n days before NOW (to the day, as the data files are)
const lv = (src, key) => m.dataFreshness(NOW, src).find(x => x.key === key).level;

// ---- 1. the pure helper
t.ok('dataFreshness is exported', typeof m.dataFreshness === 'function');
t.eq('three sources, in order', m.dataFreshness(NOW, {}).map(x => x.key), ['feed', 'tiers', 'meta']);
const feedAt = ms => ({ feedFetchedAt: new Date(NOW - ms).toISOString() });
t.eq('feed 1 h: ok', lv(feedAt(HOUR), 'feed'), 'ok');
t.eq('feed exactly 12 h: ok', lv(feedAt(12 * HOUR), 'feed'), 'ok');
t.eq('feed 12 h + 1 min: old', lv(feedAt(12 * HOUR + 6e4), 'feed'), 'old');
t.eq('feed exactly 48 h: old', lv(feedAt(48 * HOUR), 'feed'), 'old');
t.eq('feed 48 h + 1 min: stale', lv(feedAt(48 * HOUR + 6e4), 'feed'), 'stale');
t.eq('feed time as ms works', lv({ feedFetchedAt: NOW - 3 * DAY }, 'feed'), 'stale');
[['tiers', 'tierAsOf', 9, 21], ['meta', 'metaBuiltOn', 10, 24]].forEach(([key, field, o, s]) => {
  t.eq(key + ' ' + o + ' days: ok', lv({ [field]: dayStr(o) }, key), 'ok');
  t.eq(key + ' ' + (o + 1) + ' days: old', lv({ [field]: dayStr(o + 1) }, key), 'old');
  t.eq(key + ' ' + s + ' days: old', lv({ [field]: dayStr(s) }, key), 'old');
  t.eq(key + ' ' + (s + 1) + ' days: stale', lv({ [field]: dayStr(s + 1) }, key), 'stale');
  t.eq(key + ' dated today: ok', lv({ [field]: dayStr(0) }, key), 'ok');
  t.eq(key + ' dated in the future: ok (no negative age)', lv({ [field]: dayStr(-3) }, key), 'ok');
});
// A source with no usable date is 'unknown', never an alarm and never a throw.
[undefined, null, '', 'not a date', {}, NaN, [], false].forEach(v => {
  let r, threw = false;
  try { r = m.dataFreshness(NOW, { feedFetchedAt: v, tierAsOf: v, metaBuiltOn: v }); } catch (e) { threw = true; }
  t.ok('no crash on a bad date ' + JSON.stringify(v), !threw);
  t.ok('bad date ' + JSON.stringify(v) + ' is unknown for all three', !threw && r.length === 3 && r.every(x => x.level === 'unknown' && x.ageDays === null && typeof x.text === 'string'), r);
});
[undefined, null, 'x', 5, []].forEach(src => { let ok = true; try { ok = m.dataFreshness(NOW, src).length === 3; } catch (e) { ok = false; } t.ok('no crash when the sources argument is ' + JSON.stringify(src), ok); });
t.ok('one unknown source leaves the others alone', (r => r[0].level === 'ok' && r[1].level === 'unknown' && r[2].level === 'ok')(m.dataFreshness(NOW, { feedFetchedAt: new Date(NOW - HOUR).toISOString(), metaBuiltOn: dayStr(1) })));
t.ok('now may be a Date or an ISO string', lv({ tierAsOf: dayStr(30) }, 'tiers') === 'stale' && m.dataFreshness(new Date(NOW), { tierAsOf: dayStr(30) })[1].level === 'stale' && m.dataFreshness(new Date(NOW).toISOString(), { tierAsOf: dayStr(30) })[1].level === 'stale');
t.ok('text names the source and its age', /Events feed 3 d \(stale\)/.test(m.dataFreshness(NOW, { feedFetchedAt: new Date(NOW - 3 * DAY).toISOString() })[0].text), m.dataFreshness(NOW, { feedFetchedAt: new Date(NOW - 3 * DAY).toISOString() })[0].text);

// ---- 2-4. the app
const fakeFeed = ms => ({ source: 'test', fetchedAt: new Date(Date.now() - ms).toISOString(), events: [], gbl: [] });
const install = s => s.logic(l => {
  const P = Object.getPrototypeOf(l);
  if (P.__fresh) return;
  P.__fresh = true; window.__rn = 0; window.__setDuring = 0; window.__in = false;
  const rv = P.renderVals; P.renderVals = function (...a) { window.__rn++; window.__in = true; try { return rv.apply(this, a); } finally { window.__in = false; } };
  const ss = P.setState; P.setState = function (...a) { if (window.__in) window.__setDuring++; return ss.apply(this, a); };
});
const banner = s => s.page.locator('[data-stale-banner]');
const line = s => s.page.locator('[data-fresh-line]').first().innerText().catch(() => '');

(async () => {
  // A feed fetched 3 days ago: stale.
  const s = await session({ feed: fakeFeed(3 * DAY), width: 390, height: 844 });
  await s.load(CSV);
  await s.page.waitForFunction(() => { const l = window.__qaFindLogic(); return !!(l && l.state.feed); }, null, { timeout: 15000 });
  await install(s);
  await s.page.waitForTimeout(500);
  t.eq('Today shows one notice for a 3-day-old feed', await banner(s).count(), 1);
  const txt = await banner(s).innerText();
  t.ok('it names the feed and its age', /Stale: Events feed 3 d/.test(txt) && !/PvPoke|Meta list/.test(txt), txt);
  if (process.env.SHOT) await s.page.screenshot({ path: process.env.SHOT });
  // The render count settles: no re-render loop from the notice.
  await s.logic(() => { window.__rn = 0; }); await s.page.waitForTimeout(2500);
  const rn = await s.page.evaluate(() => window.__rn);
  t.ok('renders settle with the notice showing (' + rn + ' in 2.5 s)', rn <= 3, rn);
  t.eq('nothing set state while rendering', await s.page.evaluate(() => window.__setDuring), 0);
  // One tap opens the Diagnostics line on Settings.
  await banner(s).locator('button').first().click();
  await s.page.waitForFunction(() => { const l = window.__qaFindLogic(); return l.state.tab === 'home'; });
  await s.page.waitForTimeout(400);
  const fl = await line(s);
  t.ok('Settings > Diagnostics lists all three sources', /Events feed 3 d \(stale\)/.test(fl) && /PvPoke tiers/.test(fl) && /Meta list/.test(fl), fl);
  t.ok('and the line is on screen after the tap', await s.page.evaluate(() => { const r = document.querySelector('[data-fresh-line]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }));
  t.eq('the Diagnostics line is not the render-loop line', await s.page.locator('[data-loop-report]').count(), 0);
  // Back on Today, dismiss it: gone for the session.
  await s.go('TODAY');
  t.eq('the notice is back on Today', await banner(s).count(), 1);
  await banner(s).locator('button').nth(1).click();
  await s.page.waitForTimeout(300);
  t.eq('dismissing removes it', await banner(s).count(), 0);
  await s.go('HOME'); await s.go('TODAY');
  t.eq('it stays gone after leaving and coming back', await banner(s).count(), 0);
  t.eq('the Diagnostics line still lists the stale feed', /stale/.test(await (async () => { await s.go('HOME'); return line(s); })()), true);
  t.ok('no setState while rendering across all of it', (await s.page.evaluate(() => window.__setDuring)) === 0);
  t.ok('no uncaught page errors', s.errors.length === 0, s.errors.slice(0, 2));
  await s.close();

  // A feed that is old but not stale (20 h) and one that is fresh: no notice, and no node in the page at all.
  for (const [name, ms] of [['a 20-hour-old (old, not stale) feed', 20 * HOUR], ['a 1-hour-old feed', HOUR]]) {
    const o = await session({ feed: fakeFeed(ms), width: 390, height: 844 });
    await o.load(CSV);
    await o.page.waitForFunction(() => { const l = window.__qaFindLogic(); return !!(l && l.state.feed); }, null, { timeout: 15000 });
    await o.page.waitForTimeout(400);
    t.eq('no notice for ' + name, await banner(o).count(), 0);
    await o.go('HOME');
    t.ok('Diagnostics still lists the feed for ' + name, /Events feed \d+ h/.test(await line(o)), await line(o));
    t.ok('no page errors for ' + name, o.errors.length === 0, o.errors.slice(0, 2));
    await o.close();
  }
  // No feed at all (offline start): unknown, no alarm.
  const n = await session({ feed: false, width: 390, height: 844 });
  await n.load(CSV);
  await n.page.waitForTimeout(500);
  t.eq('no notice when there is no feed yet', await banner(n).count(), 0);
  await n.go('HOME');
  t.ok('Diagnostics says the feed has no date', /Events feed no date/.test(await line(n)), await line(n));
  t.ok('no page errors with no feed', n.errors.length === 0, n.errors.slice(0, 2));
  await n.close();
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
