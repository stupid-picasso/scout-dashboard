#!/usr/bin/env node
/**
 * test_tier_data_integrity.js — the generated tables in pokemon-mechanics.js must agree with each other.
 *   1. every id in every PvP tier / cup table resolves to a species (trailing form words are dropped: "ninetales_alolan")
 *   2. every move named in a tier-table moveset resolves in AUTHORITATIVE_MOVES
 *   3. every evolution target (REAL_EVOLUTION_TABLE, EVOLUTION_BRANCHES) is a known species
 * No network. A failure prints the offending ids.   node scripts/test_tier_data_integrity.js
 */
const vm = require('vm');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const { m, ctx } = loadMechanicsContext();
const t = checker();
const get = n => { try { return vm.runInContext(n, ctx); } catch (e) { return undefined; } };

// Moveset names PvPoke uses that the app's move table does not have. Another change removes them (by mapping or dropping
// them in the importer); delete each entry when it goes, so this test tightens. An entry that now resolves fails the test.
const KNOWN_UNRESOLVED_MOVES = new Set([
  "aegislash charge psycho cut",
  "brave bird plus",
  "dark pulse plus",
  "dive",
  "dynamic punch plus",
  "future sight",
  "future sight plus",
  "glaive rush",
  "hidden power electric",
  "hidden power fighting",
  "hidden power ice",
  "hidden power psychic",
  "liquidation plus",
  "mystical fire plus",
  "night shade plus",
  "none",
  "outrage plus",
  "plasma fists",
  "psybeam plus",
  "pyro ball",
  "seed bomb plus",
  "snipe shot",
  "surf plus",
  "techno blast douse",
  "volt tackle plus",
  "yawn",
]);

const tables = {};
for (const k of ['GREAT', 'ULTRA', 'LITTLE', 'MASTER', 'MEGA']) { const v = get('PVP_TIER_' + k); if (v) tables[k.toLowerCase()] = v; }
const cups = get('PVP_CUP_TABLES') || {};
for (const k in cups) tables['cup:' + k] = cups[k];
t.ok('tier tables were found', Object.keys(tables).length >= 5, Object.keys(tables));

// PvPoke id -> species. Tries the whole id, then drops trailing form words.
const resolveId = id => {
  const parts = id.split('_');
  for (let n = parts.length; n >= 1; n--) {
    const d = m.resolveDexByName(parts.slice(0, n).join(' '));
    if (d != null) return d;
  }
  return null;
};
const bad = [];
for (const lg in tables) for (const id in tables[lg]) if (resolveId(id) == null) bad.push(lg + ':' + id);
t.ok('every tier-table id resolves to a species', bad.length === 0, bad);

const moves = m.AUTHORITATIVE_MOVES;
const seen = new Set(), unresolved = new Map();
for (const lg in tables) for (const id in tables[lg]) {
  const e = tables[lg][id];
  for (const key of ['moves', 'shadowMoves']) for (const mv of String(e[key] || '').split('|').filter(Boolean)) {
    seen.add(mv);
    if (!moves[mv]) (unresolved.get(mv) || unresolved.set(mv, []).get(mv)).push(lg + ':' + id);
  }
}
t.ok('movesets were found', seen.size > 100, seen.size);
const fresh = [...unresolved.keys()].filter(k => !KNOWN_UNRESOLVED_MOVES.has(k));
t.ok('every moveset move resolves in AUTHORITATIVE_MOVES (except the known list)', fresh.length === 0, fresh.map(k => k + '  <- ' + unresolved.get(k).slice(0, 3).join(', ')));
const healed = [...KNOWN_UNRESOLVED_MOVES].filter(k => !unresolved.has(k));
t.ok('KNOWN_UNRESOLVED_MOVES lists only moves still unresolved', healed.length === 0, healed);
if (unresolved.size) console.log('note: unresolved move names: ' + [...unresolved.keys()].sort().join(' | '));

const evoBad = [];
const known = name => !!name && m.resolveDexByName(name) != null;
const ret = get('REAL_EVOLUTION_TABLE') || {};
for (const k in ret) if (!known(ret[k].to)) evoBad.push('REAL_EVOLUTION_TABLE[' + k + '] -> ' + ret[k].to);
const br = get('EVOLUTION_BRANCHES') || {};
for (const k in br) for (const b of br[k]) if (!known(b.to)) evoBad.push('EVOLUTION_BRANCHES[' + k + '] -> ' + b.to);
t.ok('REAL_EVOLUTION_TABLE has entries', Object.keys(ret).length > 50, Object.keys(ret).length);
t.ok('every evolution target is a known species', evoBad.length === 0, evoBad);
const srcBad = Object.keys(ret).filter(k => resolveId(k.split('|')[0].replace(/-/g, '_')) == null);
t.ok('every evolution source is a known species', srcBad.length === 0, srcBad);

// As-of date and staleness: the data carries its date, and the app can tell old or undated data from fresh.
const asOf = get('PVP_TIER_ASOF'), chk = get('TIER_CHECKED_ON');
t.ok('PVP_TIER_ASOF is an ISO date', /^\d{4}-\d\d-\d\d$/.test(String(asOf)), asOf);
t.ok('TIER_CHECKED_ON is an ISO date', /^\d{4}-\d\d-\d\d$/.test(String(chk)), chk);
const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
t.eq('fresh data is not stale', m.tierDataStatus(day(asOf, 7)).stale, false);
t.eq('data over 21 days old is stale', m.tierDataStatus(day(asOf, 30)).stale, true);

t.exit();
