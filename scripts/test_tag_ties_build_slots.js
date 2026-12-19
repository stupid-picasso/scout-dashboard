#!/usr/bin/env node
/**
 * test_tag_ties_build_slots.js - tag members never depend on roster order, and a "worth powering up" (BUILD) tag gives one slot per EVOLVED form.
 *   T1 equal rank, equal CP: the lower idx, whatever the roster order   T2 a build tag counts Vigoroth + Slakoth (-> Slaking) once
 *   T3 Jellicent + Frillish, Tinkaton + Tinkatink, Ninetales-A + Vulpix-A the same   T4 different evolved forms keep their own slots
 *   E1 extraCopyOf picks the best Master copy by the evolved form's Master rank, not by the raw IV average (see also the keep pins at the end)
 * USAGE: node scripts/test_tag_ties_build_slots.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs'), path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1; let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function groups(roster, defs, extra) {
  const ctx = { state: { tagSnap: {}, tagNames: {}, copiedKey: null }, mechanics: {},
    effectiveRosterForMatch() { return roster; }, memoDeps() { return [Math.random()]; }, sameDeps() { return false; },
    needsAppraisal() { return false; }, cupAllows() { return true; }, seasonLeague() { return null; }, gradeLimits() { return { excellent: 95 }; },
    masterFormFor() { return null; }, pvpAssess(p) { return { tier: 'A', tierRank: 1, rank: p.rank == null ? 97 : p.rank, movesOk: true }; }, gradeMeets() { return true; }, inBand() { return false; },
    isShadow() { return false; }, keepRules() { return { readyTierRank: 2 }; }, tagDefs() { return defs; }, ...(extra || {}) };
  ['tagGroups', 'pvpFormName'].forEach(n => { ctx[n] = method(n).bind(ctx); });
  return ctx.tagGroups();
}
const build = [{ key: 'GL-BUILD', title: 'b', lk: 'great', kind: 'build' }];
const DEX = { Vigoroth: 288, Slakoth: 287, Jellicent: 593, Frillish: 592, Tinkaton: 959, Tinkatink: 957, Ninetales: 38, Vulpix: 37, Gloom: 44, Oddish: 43 };
const gl = (name, to, idx, form, extra) => ({ idx, name, dex: DEX[name], form: form || '', cp: 1000, great: { evolvesTo: to }, ...(extra || {}) });
const names = g => g[0].members.map(p => p.name);
[['Vigoroth', 'Slakoth', 'Slaking'], ['Jellicent', 'Frillish', 'Jellicent'], ['Tinkaton', 'Tinkatink', 'Tinkaton']].forEach(([a, b, to]) => {
  const r = [gl(a, to, 1, '', { rank: 97 }), gl(b, to, 2, '', { rank: 96 })];
  t.eq('T2 ' + a + ' + ' + b + ' take one build slot', names(groups(r, build)).length, 1);
  t.eq('T2 ... the better rank takes it', names(groups(r, build)), [a]);
});
{ const r = [gl('Ninetales', 'Ninetales', 1, 'Alolan', { rank: 97 }), gl('Vulpix', 'Ninetales', 2, 'Alolan', { rank: 96 })];
  t.eq('T3 Ninetales-A + Vulpix-A take one build slot', names(groups(r, build)), ['Ninetales']); }
{ const r = [gl('Vigoroth', 'Slaking', 1), gl('Slakoth', 'Slaking', 2), gl('Gloom', 'Vileplume', 3), gl('Oddish', 'Bellossom', 4)];
  t.eq('T4 other evolved forms keep their own slots', names(groups(r, build)).sort(), ['Gloom', 'Oddish', 'Vigoroth']); }
// T1: equal rank and CP, every tag kind (ready tags use pvpAssess; the same copies in both roster orders)
{ const ready = [{ key: 'GL-A', title: 'a', lk: 'great', tier: 'A', kind: 'ready' }];
  const mkp = idx => ({ idx, name: 'Azumarill', dex: 184, form: '', cp: 1488, great: {} });
  const a = groups([mkp(7), mkp(3)], ready, { inBand() { return true; } })[0].members.map(p => p.idx), b = groups([mkp(3), mkp(7)], ready, { inBand() { return true; } })[0].members.map(p => p.idx);
  t.eq('T1 equal rank and CP: the same copy whatever the roster order', a, b);
  t.eq('T1 ... the lower idx', a, [3]);
  const seas = [{ key: 'SEASON', title: 's', lk: 'great', kind: 'season' }];
  const sa = groups([mkp(7), mkp(3)], seas, { inBand() { return true; } })[0].members.map(p => p.idx), sb = groups([mkp(3), mkp(7)], seas, { inBand() { return true; } })[0].members.map(p => p.idx);
  t.eq('T1 season tag too', [sa, sb], [[3], [3]]);
}
// E1: extraCopyOf's best Master copy
{ const mk = (idx, ivAvg, mrank) => ({ idx, name: 'Metagross', dex: 376, form: '', cp: 3000, ivAvg, atkIV: 14, defIV: 14, staIV: 14, mrank });
  const roster = [mk(1, 95, 90), mk(2, 90, 99), mk(3, 80, 70), mk(4, 70, 60)];
  const c = { keepKey: () => 'k', isPurified: () => false, needsAppraisal: () => false, cupKeepMap: () => new Map(), raidProfile: () => null, attackerCeilingOf: () => 0, goodLeagues: () => [],
    isShadow: () => false, leagueBestFor: () => [], risingReason: () => null, tagKeepReason: () => null, hasRaidRole: () => false, keepRules: () => ({ nearHundoIv: 99 }),
    masterBestFor: () => ({ tier: 'S' }), masterFormFor: q => ({ rank: q.mrank, tier: 'S', spreadOk: true }) };
  c.extraCopyOf = method('extraCopyOf').bind(c);
  const ctx = { groups: { k: roster } };
  const spare = roster.filter(q => c.extraCopyOf(q, ctx)).map(q => q.idx);
  t.ok('E1 the copy with the best Master rank (not the best IV average) is not a spare', spare.indexOf(2) < 0, spare);
}
// Keep pins: a Master tier S copy is hard-protected only when it is not a spare; the Master score bonus needs the spread gate
t.ok('K1 the Master tier S protection skips spare copies', /\(!extra && \/\^Master League tier S\\b\/\.test\(x\)\)/.test(SRC));
t.ok('K2 the cut score gives the Master bonus only with spreadOk', /Number\.isFinite\(mf\.rank\) && mf\.spreadOk\) \{ masterBonus/.test(SRC));
t.exit();
