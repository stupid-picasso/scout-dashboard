#!/usr/bin/env node
/**
 * test_trade_protect_best.js - Suggest trades never offers your best-IV copy.
 *   P1 owner roster: one 15/15/15 Alolan Exeggutor + two PvP-better copies, Keep 2 -> the hundo is not suggested, the Keeping line names it
 *   P2 two hundos: one stays protected, the other is a suggested extra   P3 estimated / unknown IVs never protect
 *   P4 highest-IV copy (not a hundo) is protected   P5 a lone shiny is never suggested   P6 header counts follow (total, groups)
 * USAGE: node scripts/test_trade_protect_best.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
const m = /\n  tradeSuggestions\(([^)]*)\) \{/.exec(SRC);
t.ok('tradeSuggestions exists', !!m);
if (!m) t.exit();
const open = m.index + m[0].length - 1;
let depth = 0, j = open;
for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
const fn = new Function(...m[1].split(',').map(s => s.trim()), SRC.slice(open + 1, j));
const real = loadMechanicsContext().m;
let seq = 0;
const mon = o => ({ idx: 'p' + (++seq), name: 'Exeggutor', dex: 103, form: 'alola', cp: 1000, ivAvg: 50, atk: 5, def: 5, sta: 5, rank: 0, ...o });
function mk() {
  const ctx = { state: {}, mechanics: { speciesClassFor: d => real.speciesClassFor(d) },
    keepContext(r) { return { r }; }, keepKey(p) { return p.dex + '_' + String(p.form || '').toLowerCase(); }, keepReasons() { return []; },
    bestRank(p) { return p.rank; }, ivsOf(p) { return [p.atk, p.def, p.sta]; }, needsAppraisal(p) { return !!p.est; },
    isShadow() { return false; }, isPurified() { return false; }, memoDeps() { return [Math.random()]; }, sameDeps() { return false; } };
  ctx.tradeSuggestions = fn.bind(ctx);
  return ctx;
}
const idxs = r => r.groups.reduce((a, g) => a.concat(g.rows.map(x => x.idx)), []).sort();
{ const hundo = mon({ cp: 3052, atk: 15, def: 15, sta: 15, ivAvg: 100, rank: 0 }), a = mon({ cp: 1356, ivAvg: 53, atk: 8, def: 8, sta: 8, rank: 80 }), b = mon({ cp: 2367, ivAvg: 60, atk: 9, def: 9, sta: 9, rank: 90 });
  const r = mk().tradeSuggestions([hundo, a, b], { keep: 2 });
  t.eq('P1 the only hundo is not suggested', idxs(r), []);
  const c = mon({ cp: 500, ivAvg: 10, atk: 1, def: 1, sta: 1, rank: 5 }), r2 = mk().tradeSuggestions([hundo, a, b, c], { keep: 2 });
  t.eq('P1 a plain extra still is, and counts follow', [idxs(r2), r2.total, r2.groups.length], [[c.idx], 1, 1]);
  t.ok('P1 the Keeping line names the hundo and its reason', /CP 3052/.test(r2.groups[0].keepLine) && /Your only hundo/.test(r2.groups[0].keepLine), r2.groups[0].keepLine); }
{ const h1 = mon({ cp: 3000, atk: 15, def: 15, sta: 15, rank: 1 }), h2 = mon({ cp: 2900, atk: 15, def: 15, sta: 15, rank: 2 }), a = mon({ cp: 1300, atk: 8, def: 8, sta: 8, rank: 80 }), b = mon({ cp: 2300, atk: 9, def: 9, sta: 9, rank: 90 });
  const r = mk().tradeSuggestions([h1, h2, a, b], { keep: 2 });
  t.eq('P2 with two hundos exactly one is suggested', idxs(r).length, 1);
  t.ok('P2 the other hundo is the extra', idxs(r)[0] === h1.idx || idxs(r)[0] === h2.idx, idxs(r)); }
{ const e = mon({ cp: 3052, atk: 15, def: 15, sta: 15, est: true, rank: 0 }), a = mon({ rank: 80 }), b = mon({ rank: 90 });
  t.eq('P3 estimated IVs do not protect', idxs(mk().tradeSuggestions([e, a, b], { keep: 2 })), [e.idx]); }
{ const hi = mon({ cp: 2000, atk: 15, def: 14, sta: 15, rank: 0 }), a = mon({ atk: 5, def: 5, sta: 5, rank: 80 }), b = mon({ atk: 6, def: 6, sta: 6, rank: 90 });
  t.eq('P4 the highest-IV copy at 98%+ is protected', idxs(mk().tradeSuggestions([hi, a, b], { keep: 2 })), []); }
{ const s = mon({ shiny: true, atk: 15, def: 15, sta: 15 }), n1 = mon({ rank: 80 }), n2 = mon({ rank: 90 });
  t.eq('P5 a lone shiny is never suggested (shiny copies are their own group)', idxs(mk().tradeSuggestions([s, n1, n2], { keep: 1 })).includes(s.idx), false); }
{ const lo = mon({ cp: 2000, atk: 14, def: 14, sta: 14, rank: 0 }), a = mon({ atk: 5, def: 5, sta: 5, rank: 80 }), b = mon({ atk: 6, def: 6, sta: 6, rank: 90 });
  t.eq('P7 a best copy below 98% is not protected', idxs(mk().tradeSuggestions([lo, a, b], { keep: 2 })), [lo.idx]); }
t.exit();
