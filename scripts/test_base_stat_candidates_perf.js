#!/usr/bin/env node
/**
 * test_base_stat_candidates_perf.js - baseStatCandidates is asked about every copy by every roster-wide pass (the data-quality check alone
 * calls it 1,500 times for a 1,500-Pokemon roster) and used to scan every key of BASE_STATS_BY_FORM (about 1,300) on each call. It must give
 * the same answer as before for every dex and form in the real pokemon-mechanics.js, without scanning the form table per call, hand out
 * answers a caller can change without harming the next one, and follow a change of mechanics object.
 * Extracts the real method from Scout Dashboard.dc.html (env SCOUT_SRC points at another copy of the file, used to prove the test fails on
 * the old code).
 * USAGE: node scripts/test_base_stat_candidates_perf.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

const at = SRC.indexOf('\n  baseStatCandidates(item) {');
if (at < 0) { console.log('FAIL baseStatCandidates not found'); process.exit(1); }
let depth = 0, j = SRC.indexOf('{', at + 5);
const open = j;
for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
const body = SRC.slice(open + 1, j);
const make = mechanics => { const ctx = { mechanics }; ctx.baseStatCandidates = new Function('item', body).bind(ctx); return ctx; };

// The method as it was before the index and the cache: scan every form key on every call.
function oldCandidates(mech, item) {
  if (!mech || !item.dex) return [];
  const out = [], seen = new Set();
  const push = (base, form) => { if (!base) return; const key = base.join(','); if (seen.has(key)) return; seen.add(key); out.push({ base, form }); };
  const byForm = mech.BASE_STATS_BY_FORM || {};
  if (item.matchedForm) push(byForm[item.dex + '_' + String(item.matchedForm).toLowerCase()], item.matchedForm);
  push(mech.BASE_STATS[item.dex], null);
  push(byForm[item.dex + '_normal'], 'normal');
  const prefix = item.dex + '_';
  Object.keys(byForm).forEach(k => { if (k.indexOf(prefix) === 0) push(byForm[k], k.slice(prefix.length)); });
  return out;
}

const byForm = m.BASE_STATS_BY_FORM;
const dexes = new Set(Object.keys(m.BASE_STATS).map(Number));
const formsOf = new Map();
Object.keys(byForm).forEach(k => {
  const i = k.indexOf('_'); if (i < 1) return;
  const d = Number(k.slice(0, i)); dexes.add(d);
  (formsOf.get(d) || formsOf.set(d, []).get(d)).push(k.slice(i + 1));
});
t.ok('the real tables are big enough to mean something (' + dexes.size + ' dex numbers, ' + Object.keys(byForm).length + ' form rows)', dexes.size > 900 && Object.keys(byForm).length > 300);

const ctx = make(m);
let compared = 0, bad = 0, firstBad = '';
const sameAsOld = (item) => {
  compared++;
  const got = ctx.baseStatCandidates(item), want = oldCandidates(m, item);
  if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; if (!firstBad) firstBad = JSON.stringify(item) + ' got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want); }
};
for (const d of dexes) {
  const forms = [undefined, null, '', 'normal', 'Normal', 'Alolan', 'alola', 'Galarian', 'Hisuian', 'Paldea', 'no such form'];
  (formsOf.get(d) || []).forEach(f => { forms.push(f, f.toUpperCase(), f[0].toUpperCase() + f.slice(1)); });
  for (const f of forms) { sameAsOld({ dex: d, matchedForm: f }); sameAsOld({ dex: String(d), matchedForm: f }); }
  sameAsOld({ dex: d });
  sameAsOld({ dex: d, form: 'alola' });   // only matchedForm is read
}
sameAsOld({ dex: 0 }); sameAsOld({ dex: null }); sameAsOld({}); sameAsOld({ dex: 99999, matchedForm: 'x' });
t.ok('same answer as the scanning version for every dex and form (' + compared + ' asks)', bad === 0, firstBad);
t.eq('no dex, no answer', [ctx.baseStatCandidates({}), make(null).baseStatCandidates({ dex: 25 })], [[], []]);

// No scan of the form table per call.
const realKeys = Object.keys;
let scans = 0;
Object.keys = function (o) { if (o === byForm) scans++; return realKeys(o); };
const CALLS = 50000;
const picks = [...dexes].filter(d => formsOf.has(d)).slice(0, 40);
const t0 = process.hrtime.bigint();
let total = 0;
try {
  for (let i = 0; i < CALLS; i++) { const d = picks[i % picks.length]; total += ctx.baseStatCandidates({ dex: d, matchedForm: formsOf.get(d)[i % formsOf.get(d).length] }).length; }
} finally { Object.keys = realKeys; }
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
t.ok(CALLS + ' calls read the form table at most once (it was read ' + scans + ' times)', scans <= 1, scans);
t.ok(CALLS + ' calls take under 1 s (' + ms.toFixed(0) + ' ms)', ms < 1000, ms.toFixed(0) + ' ms');
t.ok('the calls found candidates', total > CALLS);

// An answer can be changed by the caller without changing the next one.
const probe = { dex: picks[0], matchedForm: formsOf.get(picks[0])[0] };
const first = ctx.baseStatCandidates(probe), snap = JSON.stringify(first);
first.push({ base: [0, 0, 0], form: 'junk' }); first[0].form = 'changed'; first[0].extra = 1; first.length = 0;
t.eq('a caller that edits or empties its answer does not change the next answer', JSON.stringify(ctx.baseStatCandidates(probe)), snap);
t.ok('two asks give separate arrays', ctx.baseStatCandidates(probe) !== ctx.baseStatCandidates(probe));

// A new mechanics object (data reloaded, or another test's stub) is not answered from the old one's table.
const other = { BASE_STATS: { 7: [1, 2, 3] }, BASE_STATS_BY_FORM: { '7_alola': [4, 5, 6], '7_normal': [7, 8, 9] } };
const before = ctx.baseStatCandidates({ dex: 7 });
ctx.mechanics = other;
t.eq('a different mechanics object gives its own table', ctx.baseStatCandidates({ dex: 7, matchedForm: 'Alola' }), [{ base: [4, 5, 6], form: 'Alola' }, { base: [1, 2, 3], form: null }, { base: [7, 8, 9], form: 'normal' }]);
ctx.mechanics = m;
t.eq('and the first one is back when it returns', ctx.baseStatCandidates({ dex: 7 }), before);

t.exit();
