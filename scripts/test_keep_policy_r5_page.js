#!/usr/bin/env node
/**
 * test_keep_policy_r5_page.js - the real page (Chromium) for keep policy round 5:
 *   P1 at a Keep best target of 1 no copy that is in a tag list (the Tag screen) is offered for transfer
 *   P2 the Keep best panel says the target cannot be reached when locked copies keep the roster above it, and names the new locks
 *   P3 at a lower target the kept count never goes up (hard locks do not depend on the target)
 * USAGE: node scripts/test_keep_policy_r5_page.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();
(async () => {
  let session, close;
  try { ({ session, close } = require('./qa/qa_lib')); } catch (e) { t.ok('P0 qa_lib loads', false, String(e)); t.exit(); }
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: false, width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'));
  const read = async target => {
    await s.set({ cutTarget: target, cutTargetDraft: String(target) }); await s.page.waitForTimeout(300);
    return s.logic(l => {
      const tc = l.transferCandidates(), out = new Set(tc.map(x => String(x.p.idx))), tagged = [];
      l.tagGroups().forEach(g => { if (g.kind !== 'trade') g.members.forEach(p => tagged.push(p)); });
      return { n: l.effectiveRosterForMatch().length, transfer: tc.length, tagged: tagged.length, taggedOut: tagged.filter(p => out.has(String(p.idx))).length };
    });
  };
  const lo = await read(1), hi = await read(300);
  t.ok('P0 the roster has tag members to judge', lo.tagged > 0, lo);
  t.eq('P1 no tag-list member is offered for transfer at a target of 1', lo.taggedOut, 0);
  t.eq('P1 nor at 300', hi.taggedOut, 0);
  t.ok('P3 a lower target never keeps more', lo.n - lo.transfer <= hi.n - hi.transfer, [lo, hi]);
  await s.set({ tab: 'home', cutTarget: 1, cutTargetDraft: '1', cutListRevealed: true }); await s.page.waitForTimeout(1200);
  const txt = await s.page.evaluate(() => document.body.innerText);
  t.ok('P2 the panel says the target cannot be reached', /Only \d+ can be cut/.test(txt) && /cannot be reached/.test(txt), txt.slice(0, 400));
  t.ok('P2 and names tag-list members and best league copies among the locks', /tag-list member/.test(txt) && /best Great, Ultra or Little copy/.test(txt));
  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
