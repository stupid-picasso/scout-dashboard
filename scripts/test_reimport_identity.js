#!/usr/bin/env node
/**
 * test_reimport_identity.js - a re-import renumbers the roster rows; nothing saved about one Pokemon may move to another.
 *   F  favourites the app asked for stay soft on the same copy only; a real favourite that takes the old row number is a hard lock;
 *      look-alikes and entries saved as bare row numbers are a hard lock
 *   T  saved teams keep locking their own members (after a power-up too, and for members saved by row number)
 *   H  "Keep for now" holds the same Pokemon
 *   O  TM-used marks, tag lists, keep/release choices and Mega marks follow the Pokemon through an import
 * USAGE: node scripts/test_reimport_identity.js     RI_SRC=<path> runs it on another copy of the source (used to prove it fails on origin/main)
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.RI_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
const m = loadMechanics();
global.localStorage = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = String(v); }, removeItem(k) { delete this.d[k]; } };
global.setTimeout = () => 0;   // the import and toast timers are not under test

const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'protectedTopIv', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal',
  'monRef', 'refMatches', 'refKeys', 'teamMemberRows', 'savedTeamLocks', 'appFavouriteOf', 'heldIdx', 'eliteDoneIdx', 'taggedIdx', 'carryRowKeys',
  'applyCsvImport', 'copyKeyMap', 'copyKeyOf', 'keeperOverrideOf', 'setKeeperOverride', 'keeperFavouritedDone', 'saveProtectPrefs', 'saveTeam', 'holdTransfer',
  'transferCandidates', 'toggleEliteTmDone', 'tagStatus', 'tagDone'];
function method(name) {
  const mm = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!mm) return null;   // not in the old source: the checks fail instead of this loader
  const open = mm.index + mm[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mm[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
function app(roster, state) {
  const ctx = {
    mechanics: m, memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }),
    sizeProtected: () => false, sizeTagOf: () => '', hasRaidRole: () => false, maxTopFor: () => null, risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null,
    sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null, megaTagFor: () => null, movesetDataNote: () => 'unknown',
    raidProfile: () => null, attackerCeilingOf: () => null, goodLeagues: () => [], masterRankFor: () => null, typesOf: () => [], starsOf: () => 0, bestRank: () => 0, leagueBestFor: () => [], masterBestFor: () => null,
    ivsOf: p => [p.atkIV, p.defIV, p.staIV], tradeFirstOf: () => false, dominatedDuplicates: () => [], triageQueue: () => [], replacedBy: () => null, isLowValueMon: () => false,
    haptic: () => {}, offerUndo: () => {}, clearDerivedCaches: () => {}, sanitizeRoster: r => r.map(p => ({ ...p })),
    cutSafeSummary: () => ({ show: [] }),
    effectiveRosterForMatch() { return this.state.roster; },
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    state: { roster, cutTarget: 1, savedTeams: [], appFavourited: [], appFavRefs: {}, transferHold: [], eliteTmDone: [], tagSnap: {}, keeperOverrides: {}, megaMarks: {}, addedPokemon: [], removedIds: [], ivOverrides: {}, completedIds: [], transferQueue: [], ...state }
  };
  FNS.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const mon = (idx, name, cp, o) => ({ idx, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: 3, defIV: 4, staIV: 5, ivAvg: 27, cp, hp: 60 + (cp % 40), weight: (cp / 37).toFixed(2) + 'kg', height: (cp / 911).toFixed(2) + 'm', shadowPurified: '0', great: { rankPct: 50 }, ...o });
// the same Pokemon as a new scan numbers them: the given records, renumbered from 1 in this order
const renumber = list => list.map((p, i) => ({ ...p, idx: i + 1 }));
const reimport = (a, list) => a.applyCsvImport(renumber(list), [], 'new.csv', a.state.roster.length, false);
const by = (a, cp) => a.state.roster.find(p => p.cp === cp);
const why = (a, p) => a.keepFull(p, a.keepContext(a.state.roster));
const run = (name, fn) => { try { fn(); } catch (e) { t.ok(name + ' ran', false, e.message); } };
const SOFT = 'Favourited from the keeper list';

run('F', () => {
  const asked = mon(1, 'Gengar', 1948), real = mon(2, 'Throh', 2020, { favorite: true }), other = mon(3, 'Azumarill', 1206);
  const a = app([asked, real, other]);
  a.keeperFavouritedDone({ ids: ['1'] });
  Object.assign(by(a, 1948), { favorite: true });
  t.ok('F1 the copy the app asked for is a soft favourite', why(a, by(a, 1948)).all.includes(SOFT));
  reimport(a, [by(a, 2020), by(a, 1948), by(a, 1206)]);   // Throh takes row 1
  t.ok('F2 a real favourite that took the old row number is a hard lock', why(a, by(a, 2020)).hard.includes('Favourite') && !why(a, by(a, 2020)).all.includes(SOFT), why(a, by(a, 2020)).all);
  t.ok('F3 the asked copy is still soft on its new number', why(a, by(a, 1948)).all.includes(SOFT), why(a, by(a, 1948)).all);
  // the same list arriving without an import (another device imported and synced)
  a.state.roster = renumber([other, { ...real }, { ...asked, favorite: true }]);
  t.ok('F4 a synced renumbering does not move it either', why(a, by(a, 2020)).hard.includes('Favourite') && why(a, by(a, 1948)).all.includes(SOFT));
  // two look-alikes, one asked for: which favourite is the app's cannot be told
  const twin = mon(2, 'Gengar', 1948), b = app([asked, twin].map(p => ({ ...p })));
  b.keeperFavouritedDone({ ids: ['1'] });
  b.state.roster.forEach(p => { p.favorite = true; });
  t.ok('F5 more favourited look-alikes than asked for: all hard', b.state.roster.every(p => why(b, p).hard.includes('Favourite')));
  const old = app([mon(1, 'Throh', 2020, { favorite: true })], { appFavourited: ['1'] });
  t.ok('F6 an entry saved as a bare row number is a hard lock', why(old, old.state.roster[0]).hard.includes('Favourite'));
});

run('T', () => {
  const x = mon(1, 'Azumarill', 1490), y = mon(2, 'Medicham', 1480), z = mon(3, 'Altaria', 1470), s = mon(4, 'Pawniard', 783);
  const a = app([x, y, z, s]);
  a.saveTeam({ league: 'great', members: [x, y, z].map(p => ({ p })) });
  const locked = () => a.state.roster.filter(p => why(a, p).hard.some(r => /saved team/.test(r))).map(p => p.name).sort();
  reimport(a, [s, y, x, z]);
  t.eq('T1 the lock stays on the members', locked(), ['Altaria', 'Azumarill', 'Medicham']);
  reimport(a, [s, { ...by(a, 1490), cp: 1500, hp: 140 }, by(a, 1480), by(a, 1470)]);
  t.eq('T2 a powered-up member stays locked', locked(), ['Altaria', 'Azumarill', 'Medicham']);
  // saved by an older version: row number, name and CP only
  const legacy = [{ id: 'tm-1', name: 'Great team', league: 'great', members: [{ name: 'Azumarill', form: null, idx: 1, cp: 1490 }] }];
  const b = app(renumber([s, { ...x, cp: 1200, weight: '1kg' }, x]), { savedTeams: legacy });
  t.ok('T3 an old member is found by name and CP after renumbering', why(b, by(b, 1490)).hard.includes('In your saved team Great team'));
  const c = app(renumber([s, { ...x, cp: 1600 }, { ...x, cp: 1700, weight: '9kg' }]), { savedTeams: legacy });
  t.ok('T4 an old member that cannot be told apart locks every copy of its name', c.state.roster.filter(p => p.name === 'Azumarill').every(p => why(c, p).hard.some(r => /saved team/.test(r))) && !why(c, by(c, 783)).all.some(r => /saved team/.test(r)));
});

run('H', () => {
  const x = mon(1, 'Fearow', 900), y = mon(2, 'Raticate', 901), a = app([x, y], { keeperOverrides: {} });
  a.state.roster.forEach(p => a.setKeeperOverride(p, 'release'));
  const ids = () => a.transferCandidates().map(c => c.p.cp).sort();
  t.eq('H0 both are candidates', ids(), [900, 901]);
  a.holdTransfer(by(a, 900));
  reimport(a, [y, x]);
  t.eq('H1 the held Pokemon stays held, the other one is not held in its place', ids(), [901]);
});

run('O', () => {
  const x = mon(1, 'Sableye', 900), y = mon(2, 'Raticate', 901), a = app([x, y]);
  a.toggleEliteTmDone(1);
  a.tagDone({ key: 'GL-S', members: [by(a, 900)] });
  a.state.megaMarks = { 1: { at: Date.now(), key: 'mega' } };
  a.state.keeperOverrides = { 1: 'release' };   // saved by an older version, by row number
  reimport(a, [y, x]);
  const sableye = by(a, 900);
  t.eq('O1 the TM-used mark follows', a.eliteDoneIdx ? [...a.eliteDoneIdx()] : a.state.eliteTmDone, [sableye.idx]);
  t.eq('O2 the tag list still means the same Pokemon', a.tagStatus({ key: 'GL-S', members: [sableye] }).stale, false);
  t.eq('O3 an old release choice does not move to a stranger', [a.keeperOverrideOf(sableye), a.keeperOverrideOf(by(a, 901))], ['release', undefined]);
  t.eq('O4 the Mega mark follows', Object.keys(a.state.megaMarks), [String(sableye.idx)]);
  a.toggleEliteTmDone(sableye.idx);
  t.eq('O5 the TM mark can be removed again', a.state.eliteTmDone, []);
});

t.exit();
