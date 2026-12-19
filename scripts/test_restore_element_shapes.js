#!/usr/bin/env node
/**
 * test_restore_element_shapes.js - the elements of the saved lists and tables are checked, not only the top-level types.
 * restoreClean (a backup) and the schema's read step (the device copy at launch, a cloud read) must leave every element of
 * events, savedTeams, maxBattles, history, megaEnergyInventory and chatMessages in the shape the screens read, whatever the file holds.
 * Before: events:[null] / savedTeams:[null] passed the type check, were saved to the device copy, and crashed the render
 * ("reading 'members'") on every launch after.
 *   E1 fixed bad elements per key (null, numbers, text, lists, half-built objects)   E2 property pass over random mixes
 *   E3 the launch / cloud read step (schema norm) cleans the same way   E4 good data passes through unchanged
 * USAGE: node scripts/test_restore_element_shapes.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { checker } = require('./lib/testkit');
const { readSrc, member, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const App = makeClass(SRC, ['SYNC_SCHEMA', 'dataFields', 'RESTORE_EXCLUDED_KEYS', 'restoreClean', 'cleanElements', 'sanitizeRoster', 'mergeIvOverrides', 'normalizeCandyInventory']);
const app = new App();
app.state = { ivOverrides: {} };
if (!app.sanitizeRoster) app.sanitizeRoster = v => v;
if (!app.mergeIvOverrides) app.mergeIvOverrides = (a, b) => b;
if (!app.normalizeCandyInventory) app.normalizeCandyInventory = v => v;

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const SHAPES = {
  events: e => isObj(e) && (e.species === undefined || (Array.isArray(e.species) && e.species.every(n => typeof n === 'string'))),
  savedTeams: x => isObj(x) && Array.isArray(x.members) && x.members.every(isObj),
  maxBattles: isObj,
  history: isObj,
  chatMessages: m => isObj(m) && typeof m.content === 'string' && typeof m.role === 'string'
};
const JUNK = [null, undefined, 0, 7, 'x', '', true, [], [1], {}, { species: 'abc' }, { species: [null, 3, 'Mew'] }, { members: null }, { members: [null, 1, { name: 'A' }] }, { id: 'ok', role: 'user', content: 5 }, { role: 'user', content: 'hi' }];
const GOOD = { events: [{ id: 'e1', title: 'T', date: '2026-12-20', species: ['Mew'] }], savedTeams: [{ id: 't1', name: 'Great', members: [{ name: 'A', idx: 1 }], wins: 1, losses: 0 }],
  maxBattles: [{ id: 'mb1', star: 3, result: 'win' }], history: [{ date: '2026-12-01', count: 5, avgIV: 70 }], chatMessages: [{ role: 'user', content: 'hi' }] };
const dump = (name, f) => { try { f(); } catch (e) { t.ok(name + ' threw: ' + e.message, false); } };

// E1
dump('E1', () => {
  Object.keys(SHAPES).forEach(k => {
    const res = app.restoreClean({ roster: [], [k]: JUNK });
    t.ok('E1 ' + k + ' restoreClean accepts the file', !res.error && Array.isArray(res.data[k]), res.error);
    t.ok('E1 ' + k + ' every element has the shape the screens read', res.data && res.data[k].every(SHAPES[k]), JSON.stringify(res.data && res.data[k]));
  });
  const inv = app.restoreClean({ roster: [], megaEnergyInventory: { a: null, b: 5, c: 'x', d: { name: 'Latios', amount: 10, status: 'oops' }, e: { name: 'Mew', amount: 1 } } });
  t.eq('E1 megaEnergyInventory keeps only table rows that are objects', Object.keys(inv.data.megaEnergyInventory).sort(), ['d', 'e']);
  t.eq('E1 a status that is not a table becomes one', inv.data.megaEnergyInventory.d.status, {});
  // the render reads, run on the cleaned data: nothing throws
  const teams = app.restoreClean({ roster: [], savedTeams: [null, { id: 'x', members: null }, { id: 'y', members: [null, { name: 'A' }] }] }).data.savedTeams;
  t.eq('E1 the saved-team row read (members.map) does not throw', teams.map(x => x.members.map(m => m.name).join(' ')), ['', 'A']);
});
// E2: random mixes
dump('E2', () => {
  let seed = 12345; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let bad = 0;
  for (let i = 0; i < 300; i++) {
    const file = { roster: [] };
    Object.keys(SHAPES).forEach(k => { file[k] = Array.from({ length: rnd(6) }, () => (rnd(2) ? JUNK[rnd(JUNK.length)] : GOOD[k][0])); });
    const res = app.restoreClean(file);
    if (res.error) { bad++; continue; }
    Object.keys(SHAPES).forEach(k => { if (!res.data[k].every(SHAPES[k])) bad++; });
  }
  t.eq('E2 300 random files: every element of every key is well-formed', bad, 0);
});
// E3: the read step
dump('E3', () => {
  const field = k => app.dataFields().find(f => f.key === k);
  Object.keys(SHAPES).forEach(k => {
    const f = field(k);
    t.ok('E3 ' + k + ' has a read step', !!(f && typeof f.norm === 'function'));
    if (!f || !f.norm) return;
    const out = f.norm(JUNK.slice(), app);
    t.ok('E3 ' + k + ' read step leaves well-formed elements', Array.isArray(out) && out.every(SHAPES[k]), JSON.stringify(out));
  });
  const inv = field('megaEnergyInventory');
  t.eq('E3 megaEnergyInventory read step drops non-objects', inv && inv.norm ? Object.keys(inv.norm({ a: null, b: { name: 'x' } }, app)) : null, ['b']);
});
// E4
dump('E4', () => {
  Object.keys(GOOD).forEach(k => t.eq('E4 ' + k + ' good data is unchanged', app.restoreClean({ roster: [], [k]: GOOD[k] }).data[k], GOOD[k]));
});
t.exit();
