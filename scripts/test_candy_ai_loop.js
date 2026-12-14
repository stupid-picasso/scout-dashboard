#!/usr/bin/env node
/**
 * test_candy_ai_loop.js - the candy AI job must not be started by both passes of the dust allocator ("Page Unresponsive" after sign-in).
 * INCIDENT (2026-12-14): the owner's account (hundreds of Pokemon with candy contested between evolving and powering up) froze the page for
 * good right after sign-in. dustAllocator calls dustPlan twice per render: once with the whole candy stock, and again for the raid lane with
 * the candy the PvP lane already spent (candyUsed). Both called ensureCandyAiDecisions with a different contested set, so a different signature:
 * each render started a new job (setState in render, candyAiBusy), whose end re-rendered, which started the other signature's job, for ever.
 * Found by driving the real page against the owner's cloud document (see PR). Here: the real method sources, a stand-in app.
 * USAGE: node scripts/test_candy_ai_loop.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();
function body(sig) {
  const i = SRC.indexOf(sig); if (i < 0) throw new Error('no ' + sig);
  const open = SRC.indexOf('{', i); let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '('); if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
const lvl = 20, ceiling = 22, cost = m.powerUpCostBetween(lvl, ceiling, {});
const charmeleon = { idx: 'b', name: 'Charmeleon', form: '', dex: 5, lvlMin: lvl, atkIV: 15, defIV: 15, staIV: 15 };
const queue = [{ p: { name: 'Charmander', idx: 'c1' }, evo: { need: 175, ready: true }, fundable: true }];
let asked = [];
const w = make(['dustPlan'], {
  effectiveRosterForMatch: () => [charmeleon], levelCeiling: () => ceiling, baseStatsOf: p => m.BASE_STATS[p.dex], ivsOf: p => [p.atkIV, p.defIV, p.staIV],
  isShadow: () => false, isPurified: () => false, candyStockFor: () => ({ candy: 175 + cost.candy - 1, xlCandy: null }), evolveQueue: () => queue,
  ensureCandyAiDecisions: c => { asked.push(c.length); }
}, { dustReserve: 0, stardustBalance: 10000000, completedIds: [], candyAiDecisions: {} });
w.dustPlan();
t.eq('the plan asked for with the whole stock starts the AI job', asked, [1]);
asked = [];
w.dustPlan(5000000, '', { charmander: 10 });
t.eq('the second pass (candy already spent by the PvP lane) does not start a job', asked, []);
t.exit();
