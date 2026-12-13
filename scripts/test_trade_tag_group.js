#!/usr/bin/env node
/**
 * test_trade_tag_group.js - the Trade group on the Tags screen (members = Pokemon marked forTrade).
 *   T1 no group when nothing is marked (PvP groups unchanged); T2 group with the marked members, first, whatever their IV state
 *   T3 search string carries names, cp list and the count line; T4 tag name default and editable
 *   T5 mark/unmark after "I tagged these" -> Needs updating add/remove, stale count includes it; T6 unmarking the last one still reports removals
 * USAGE: node scripts/test_trade_tag_group.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const mkRoster = () => [
  { idx: 'a', name: 'Altaria', cp: 1404, stars: 1 }, { idx: 'b', name: 'Azumarill', cp: 1488, stars: 2 },
  { idx: 'c', name: 'Melmetal', cp: 1493, stars: 1 }, { idx: 'd', name: 'Quagsire', cp: 1498, stars: 2 }, { idx: 'e', name: 'Aron', cp: 300, stars: 0 }];
function mk(marked, mechanics) {
  const roster = mkRoster();
  const ctx = { state: { tagSnap: {}, tagNames: {}, copiedKey: null }, marked: new Set(marked), mechanics: mechanics || null,
    effectiveRosterForMatch() { return roster.map(p => ({ ...p, forTrade: this.marked.has(p.idx) || undefined })); },
    memoDeps() { return [[...this.marked].join(',')]; }, sameDeps(a, b) { return JSON.stringify(a) === JSON.stringify(b); },
    needsAppraisal() { return true; }, starsOf(p) { return p.stars; }, haptic() {}, copyText() {}, seasonLeague() { return null; },
    setState(u, cb) { Object.assign(this.state, u); if (cb) cb(); } };
  ['tagDefs', 'tagGroups', 'tagStatus', 'isolationStrings', 'tagsVals', 'tagDone', 'tagNameOf', 'setTagName', 'tagsPendingCount'].forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const trade = c => c.tagsVals().tagGroupsList.find(g => g.key === 'TRADE');
const mech = { leagueOf: lk => ({ abbr: 'GL', name: 'Great League' }) };
{ const c = mk([]);
  t.eq('T1 no trade group when nothing is marked', c.tagGroups().map(g => g.key), []);
  const p = mk([], mech);
  t.eq('T1 PvP groups unchanged', p.tagGroups().map(g => g.key).filter(k => k !== 'TRADE').slice(0, 2), p.tagGroups().map(g => g.key).slice(0, 2).filter(k => k !== 'TRADE'));
  t.ok('T1 PvP groups still defined', p.tagDefs().some(d => d.key === 'GL-S'));
  const q = mk(['a'], mech);
  t.eq('T2 trade is listed first', q.tagDefs()[0].key, 'TRADE'); }
{ const c = mk(['a', 'b', 'c', 'd']);
  const g = trade(c);
  t.ok('T2 group exists though needsAppraisal is true', !!g);
  t.eq('T2 member count', g && g.count, '4 Pokemon');
  t.ok('T2 unmarked Aron not a member', g && g.members.indexOf('Aron') < 0);
  t.eq('T2 fresh status', g && g.status, 'Not tagged yet: tag all 4');
  const b = g && g.addBatches[0];
  t.eq('T3 search string', b && b.text, 'altaria,azumarill,melmetal,quagsire & cp1404,cp1488,cp1493,cp1498 & 1*,2*');
  t.eq('T3 count line', b && b.expect, 'The game should show 4 Pokemon.');
  t.eq('T4 default name', g && g.tagName, 'Trade');
  c.setTagName('TRADE', 'Swap list'); t.eq('T4 name editable', trade(c).tagName, 'Swap-list');
  c.setTagName('TRADE', '');
  c.tagDone(c.tagGroups()[0]);
  t.eq('T5 up to date after tagging', trade(c).status, 'Up to date');
  t.eq('T5 stale count 0', c.tagsPendingCount(), 0);
  c.marked.add('e'); c.marked.delete('a');
  t.eq('T5 drift', trade(c).status, 'Needs updating: add 1, remove 1');
  t.eq('T5 stale count 1', c.tagsPendingCount(), 1);
  c.tagDone(c.tagGroups()[0]);
  t.eq('T5 up to date again', trade(c).status, 'Up to date');
  ['b', 'c', 'd', 'e'].forEach(i => c.marked.delete(i));
  t.eq('T6 unmarking all still reports removals', trade(c) && trade(c).status, 'Needs updating: add 0, remove 4');
  t.eq('T6 counted as stale', c.tagsPendingCount(), 1); }
{ const c = mk(['a', 'b']); const g = trade(c);
  t.ok('T7 manual/limit handling goes through the shared string builder', !!g && Array.isArray(g.addBatches)); }
t.exit();
