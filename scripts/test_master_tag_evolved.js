#!/usr/bin/env node
/**
 * test_master_tag_evolved.js - Master tags judge a Beldum as Metagross and keep ONE copy per evolved species.
 * When an unevolved copy and the finished form tie on rank (same IVs), the finished, higher-CP copy is tagged, not the first in roster order.
 */
const fs = require('fs'), path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  const open = m.index + m[0].length - 1; let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function groupFor(roster, mfOf) {
  const ctx = { state: { tagSnap: {}, tagNames: {}, copiedKey: null },
    mechanics: { leagueOf: lk => ({ abbr: lk === 'master' ? 'ML' : lk.slice(0, 2).toUpperCase(), name: lk + ' league' }) },
    effectiveRosterForMatch() { return roster; }, memoDeps() { return [roster.map(p => p.idx).join(',')]; }, sameDeps(a, b) { return JSON.stringify(a) === JSON.stringify(b); },
    needsAppraisal() { return false; }, cupAllows() { return true; }, seasonLeague() { return null; }, gradeLimits() { return { excellent: 95 }; },
    masterFormFor: mfOf, pvpAssess() { return null; }, gradeMeets() { return false; }, inBand() { return false; }, isShadow() { return false; },
    keepRules() { return { readyTierRank: 2 }; } };
  ['tagDefs', 'tagGroups'].forEach(n => { ctx[n] = method(n).bind(ctx); });
  return ctx.tagGroups().find(g => g.tier === 'S' && g.lk === 'master');
}
const mf = p => ({ name: 'Metagross', tier: 'S', rank: p.ivs === '15/13/15' ? 97 : 90, spreadOk: true });
const beldum = { idx: 97, name: 'Beldum', cp: 554, ivs: '15/13/15' }, metagross = { idx: 624, name: 'Metagross', cp: 3668, ivs: '15/13/15' };
t.eq('beldum first in the roster, same IVs: the Metagross is tagged', groupFor([beldum, metagross], mf).members.map(p => p.name), ['Metagross']);
t.eq('same, roster order reversed', groupFor([metagross, beldum], mf).members.map(p => p.name), ['Metagross']);
t.eq('a better-IV Beldum still wins over a worse Metagross', groupFor([{ ...beldum }, { ...metagross, ivs: '11/11/11' }], mf).members.map(p => p.name), ['Beldum']);
t.eq('two unevolved at equal rank: the higher CP', groupFor([{ ...beldum, idx: 1, cp: 300 }, { ...beldum, idx: 2, cp: 672 }], mf).members.map(p => p.cp), [672]);
t.exit();
