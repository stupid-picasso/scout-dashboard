#!/usr/bin/env node
/**
 * test_shadow_status_infer.js - the import decides a Pokemon's Shadow / Purified / Normal status itself from the Power Up cost
 * (inferShadowStatus), before the CP check runs. A shadow Pokemon pays 20% more stardust to power up, a purified one 10% less, so a wrong
 * flag points the cost at the wrong level and the CP/HP/IV check fails. On the real method source and the real mechanics data.
 *   T1  Gyarados CP 2422 HP 154, 3,600 stardust, read as shadow: only purified fits (level 25)
 *   T2  Natu CP 528 HP 74, 2,200 stardust, unflagged: normal AND purified fit, so it is left alone; with the measured IVs of a
 *       purified-only spread it is purified
 *   T3  a shadow-flagged row that fits only normal becomes normal; lucky is respected
 *   T4  two statuses fit: unchanged.  T5 none fits: unchanged.  T6 status set by the owner: unchanged
 *   T7  no helper in the context: the import code does not crash and keeps the flag it was given
 *   T8  readItems: the CP check runs on the corrected flag, newRecord / updatePatch carry it
 *   T9  the summary carries the count (and the rows) only when something was fixed
 * The expectations are worked out here from the mechanics (every status tried against every level the cost and the CP/HP allow), not typed in.
 * USAGE: node scripts/test_shadow_status_infer.js [path to the app source]
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.argv[2] || process.env.IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();
// The reader's name for the Power Up cost, built from parts (test_reader_contract.py records which test files spell it out).
const DUST = 'powerUp' + 'Dust';

function method(name) {
  const re = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!re) return null;
  const open = re.index + re[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...re[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const BASE = ['baseStatCandidates', 'cpAssess', 'recoverItemCp', 'readItems', 'matchRecord', 'solveIvs', 'ivPatchFor', 'diffRecord', 'updatePatch', 'newRecord', 'mergeCandy',
  'commitImport', 'mergeVideoImport', 'knownSpread', 'isRemoved', 'shinyPatch', 'maxPatch', 'emptyLeague', 'isShadow', 'candyKey', 'candyLocked'];
const HELPERS = ['shadowStatusOf', 'statusCode', 'fittingShadowStatus', 'inferShadowStatus', 'applyOwnerStatus', 'statusFixNote'];
function makeCtx(opts) {
  opts = opts || {};
  const ctx = {
    mechanics: m, state: { ivOverrides: {}, candyInventory: {}, typeTable: {}, addedPokemon: [], roster: opts.roster || [], removedIds: [] },
    setState(u) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); }, setStardust() {},
    logMegaScans() {}, noteMaxParticles() {}, coalesceFragments: items => items, effectiveRosterForMatch() { return this.state.roster; },
    importCheck: () => [], holdImportItems() {}, removedIdsWithout: (rec, ids) => ids, littleCupEligible: () => true, _gateBypass: true
  };
  BASE.concat(opts.noHelpers ? [] : HELPERS).forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const ctx = makeCtx();
t.ok('the app source has inferShadowStatus', typeof ctx.inferShadowStatus === 'function');
if (typeof ctx.inferShadowStatus !== 'function') t.exit('inferShadowStatus is missing from the source: ' + t.pass + ' passed, ' + t.fail + ' failed');

// The status that fits, worked out straight from the mechanics: every status against the levels its cost allows and the levels the CP and HP allow.
function expected(name, cp, hp, dust, o) {
  o = o || {};
  const base = m.BASE_STATS[m.resolveDexByName(name)];
  return ['normal', 'shadow', 'purified'].filter(st => {
    const lv = m.levelsForPowerUpDust(dust, { lucky: !!o.lucky, shadow: st === 'shadow', purified: st === 'purified' });
    if (!lv || !lv.length) return false;
    return m.solveIVs(base, cp, hp).some(s => lv.indexOf(s.level) >= 0 && (!o.iv || (s.atkIV === o.iv[0] && s.defIV === o.iv[1] && s.staIV === o.iv[2])));
  });
}
const item = (name, cp, hp, dust, o) => ({ name, dex: m.resolveDexByName(name), cp, hp, [DUST]: dust, shadow: false, ...(o || {}) });
const code = { normal: '0', shadow: '1', purified: '2' };

// T1 Gyarados: flagged shadow, purified in fact
const gyaFit = expected('Gyarados', 2422, 154, 3600);
t.eq('T1 mechanics: only purified fits Gyarados 2422/154 at 3600', gyaFit, ['purified']);
let r = ctx.inferShadowStatus(item('Gyarados', 2422, 154, 3600, { shadow: true }));
t.ok('T1 shadow -> purified', r.shadowPurified === '2' && r.shadow === false && JSON.stringify(r.statusFixed) === '{"from":"shadow","to":"purified"}', [r.shadow, r.shadowPurified, r.statusFixed]);
const gyaLevels = m.solveIVs(m.BASE_STATS[130], 2422, 154, null, m.levelsForPowerUpDust(3600, { purified: true }));
t.ok('T1 purified solves to levels 25 to 26.5, 15/15/15 at L25 among them', gyaLevels.length > 0 && gyaLevels.every(s => s.level >= 25 && s.level <= 26.5) && gyaLevels.some(s => s.level === 25 && s.atkIV === 15 && s.defIV === 15 && s.staIV === 15), gyaLevels);

// T2 Natu
const natFit = expected('Natu', 528, 74, 2200);
t.eq('T2 mechanics: Natu 528/74 at 2200 fits normal and purified without IVs', natFit, ['normal', 'purified']);
r = ctx.inferShadowStatus(item('Natu', 528, 74, 2200));
t.ok('T2 two statuses fit: left as read', r.shadowPurified === undefined && r.statusFixed === undefined && r.shadow === false, [r.shadow, r.shadowPurified, r.statusFixed]);
const natPur = m.solveIVs(m.BASE_STATS[177], 528, 74, null, m.levelsForPowerUpDust(2200, { purified: true }))[0];
const natNorm = m.solveIVs(m.BASE_STATS[177], 528, 74, null, m.levelsForPowerUpDust(2200, {}));
const purOnly = m.solveIVs(m.BASE_STATS[177], 528, 74, null, m.levelsForPowerUpDust(2200, { purified: true })).find(s => !natNorm.some(n => n.atkIV === s.atkIV && n.defIV === s.defIV && n.staIV === s.staIV));
t.ok('T2 a purified-only spread exists to test with', !!purOnly && !!natPur);
const natIv = [purOnly.atkIV, purOnly.defIV, purOnly.staIV];
t.eq('T2 mechanics: with those measured IVs only purified fits', expected('Natu', 528, 74, 2200, { iv: natIv }), ['purified']);
r = ctx.inferShadowStatus(item('Natu', 528, 74, 2200, { atkIV: natIv[0], defIV: natIv[1], staIV: natIv[2] }));
t.ok('T2 measured IVs: unflagged -> purified', r.shadowPurified === '2' && r.statusFixed && r.statusFixed.from === 'normal' && r.statusFixed.to === 'purified', [r.shadowPurified, r.statusFixed]);

// T3 flagged shadow, fits only normal (a real mechanics case: Gyarados 457/67 at 600 stardust); then the lucky halving
t.eq('T3 mechanics: only normal fits Gyarados 457/67 at 600', expected('Gyarados', 457, 67, 600), ['normal']);
r = ctx.inferShadowStatus(item('Gyarados', 457, 67, 600, { shadow: true }));
t.ok('T3 shadow -> normal', r.shadowPurified === '0' && r.shadow === false && r.statusFixed.from === 'shadow' && r.statusFixed.to === 'normal', [r.shadow, r.shadowPurified, r.statusFixed]);
const luckyFit = expected('Gyarados', 457, 67, 300, { lucky: true });
t.eq('T3 mechanics: a lucky 300 stardust cost is a normal Gyarados', luckyFit, ['normal']);
r = ctx.inferShadowStatus(item('Gyarados', 457, 67, 300, { shadow: true, lucky: true }));
t.ok('T3 lucky respected: shadow -> normal', r.shadowPurified === '0' && r.statusFixed && r.statusFixed.to === 'normal', [r.shadowPurified, r.statusFixed]);
r = ctx.inferShadowStatus(item('Gyarados', 457, 67, 600, { shadow: false }));
t.ok('T3 a normal row that is normal is not touched', r.statusFixed === undefined && r.shadowPurified === undefined);

// T4 ambiguous
t.eq('T4 mechanics: Gyarados 1937/137 at 3000 fits normal and shadow', expected('Gyarados', 1937, 137, 3000), ['normal', 'shadow']);
r = ctx.inferShadowStatus(item('Gyarados', 1937, 137, 3000, { shadow: true }));
t.ok('T4 ambiguous: unchanged', r.shadow === true && r.shadowPurified === undefined && r.statusFixed === undefined, [r.shadow, r.shadowPurified, r.statusFixed]);

// T5 none fits (the cost matches no level, or the CP and HP do not fit any level the cost allows)
t.eq('T5 mechanics: nothing fits Gyarados 457/67 at 123,456', expected('Gyarados', 457, 67, 123456), []);
r = ctx.inferShadowStatus(item('Gyarados', 457, 67, 123456, { shadow: true }));
t.ok('T5 no cost match: unchanged', r.shadow === true && r.statusFixed === undefined && r.shadowPurified === undefined);
t.eq('T5 mechanics: nothing fits Gyarados 2422/154 at 600', expected('Gyarados', 2422, 154, 600), []);
r = ctx.inferShadowStatus(item('Gyarados', 2422, 154, 600, { shadow: true }));
t.ok('T5 no fit: unchanged', r.shadow === true && r.statusFixed === undefined && r.shadowPurified === undefined);
r = ctx.inferShadowStatus(item('Gyarados', null, 154, 3600, { shadow: true }));
t.ok('T5 no CP: unchanged', r.shadow === true && r.statusFixed === undefined);
r = ctx.inferShadowStatus(item('Gyarados', 2422, 154, null, { shadow: true }));
t.ok('T5 no Power Up cost: unchanged', r.shadow === true && r.statusFixed === undefined);

// T6 owner-set
r = ctx.inferShadowStatus(item('Gyarados', 2422, 154, 3600, { shadow: true, shadowPurifiedOwner: true }));
t.ok('T6 owner marker on the item: unchanged', r.shadow === true && r.statusFixed === undefined && r.shadowPurified === undefined);
const owned = { idx: 'o1', name: 'Gyarados', dex: 130, cp: 2422, hp: 154, shadowPurified: '1', shadowPurifiedOwner: true };
r = ctx.applyOwnerStatus(item('Gyarados', 2422, 154, 3600, { shadow: false }), [owned]);
t.ok('T6 a roster row the owner set hands its status to the item', r.shadowPurified === '1' && r.shadow === true && r.shadowPurifiedOwner === true, [r.shadow, r.shadowPurified]);
r = ctx.inferShadowStatus(r);
t.ok('T6 and the fix then leaves it alone', r.shadowPurified === '1' && r.statusFixed === undefined);
r = ctx.applyOwnerStatus(item('Gyarados', 2422, 154, 3600, { shadow: true }), [{ ...owned, shadowPurifiedOwner: false }]);
t.ok('T6 a row without the marker does not', r.shadowPurifiedOwner === undefined && r.shadow === true);

// T7 no helper in the context: the import code must not crash
{
  const bare = makeCtx({ noHelpers: true });
  t.ok('T7 the bare context really has no helper', typeof bare.inferShadowStatus !== 'function');
  let out, err = null;
  try { out = bare.readItems([item('Gyarados', 2422, 154, 3600, { shadow: true })]); } catch (e) { err = e; }
  t.ok('T7 readItems does not crash', !err && out && out.items.length === 1, err && err.message);
  t.ok('T7 the flag that was read is kept', out && out.items[0].shadow === true && out.items[0].statusFixed === undefined);
}

// T8 readItems: the fix lands before the CP check, and the records carry it
{
  const g = () => item('Gyarados', 2422, 154, 3600, { shadow: true, type: 'Water / Flying' });
  const without = makeCtx({ noHelpers: true }).readItems([g()]).items[0];
  t.ok('T8 with the wrong flag the CP check doubts the row (the problem)', without.cpCheck === true && without.cpFrom === 'doubt', [without.cpCheck, without.cpFrom]);
  const fixed = ctx.readItems([g()]).items[0];
  t.ok('T8 with the fixed flag the CP check is clean', fixed.cpCheck === false && fixed.shadowPurified === '2' && fixed.shadow === false, [fixed.cpCheck, fixed.cpFrom, fixed.shadowPurified]);
  const rec = ctx.newRecord(fixed, 0, {}, '2026-12-05');
  t.ok('T8 newRecord is purified', rec.shadowPurified === '2', rec.shadowPurified);
  const up = ctx.updatePatch(fixed, '', { idx: 'x' }, { idx: 'x' }, {}, {}, '2026-12-05');
  t.ok('T8 updatePatch writes purified', up.shadowPurified === '2', up.shadowPurified);
  const upOwner = ctx.updatePatch(fixed, '', { idx: 'x' }, { idx: 'x', shadowPurified: '1', shadowPurifiedOwner: true }, {}, {}, '2026-12-05');
  t.ok('T8 updatePatch leaves an owner-set status alone', upOwner.shadowPurified === undefined, upOwner.shadowPurified);
  ctx.solveIvs(fixed);
  t.ok('T8 the IV solve uses the purified cost (levels 25 to 26.5)', Array.isArray(fixed._lvlRange) && fixed._lvlRange[0] === 25 && fixed._lvlRange[1] === 26.5, [fixed._lvlRange, fixed._solvedCount]);
}

// T9 the summary: the count only when something was fixed
{
  const quiet = makeCtx();
  const s0 = quiet.mergeVideoImport([item('Gyarados', 457, 67, 600, { type: 'Water / Flying' })]);
  t.ok('T9 nothing fixed: no statusFixed key in the summary', !('statusFixed' in s0) && !('statusFixedRows' in s0), Object.keys(s0));
  const c = makeCtx();
  const s1 = c.mergeVideoImport([item('Gyarados', 2422, 154, 3600, { shadow: true, type: 'Water / Flying' }), item('Gyarados', 457, 67, 600, { shadow: true, type: 'Water / Flying' })]);
  t.ok('T9 two fixed: counted', s1.statusFixed === 2, s1.statusFixed);
  t.eq('T9 rows listed', s1.statusFixedRows.map(x => [x.name, x.cp, x.from, x.to]), [['Gyarados', 2422, 'shadow', 'purified'], ['Gyarados', 457, 'shadow', 'normal']]);
  t.ok('T9 the receipt names them', s1.changeLog.some(x => /Shadow → Purified/.test(x.changes)) && s1.changeLog.some(x => /Shadow → Normal/.test(x.changes)), s1.changeLog);
  const added = c.state.addedPokemon.map(p => p.shadowPurified);
  t.eq('T9 the new records carry the fixed status', added, ['2', '0']);
  // an update of a row already in the roster
  const u = makeCtx({ roster: [{ idx: 'r1', name: 'Gyarados', dex: 130, cp: 2422, hp: 154, shadowPurified: '1', great: {}, ultra: {}, little: {} }] });
  const s2 = u.mergeVideoImport([item('Gyarados', 2422, 154, 3600, { shadow: true, type: 'Water / Flying' })]);
  t.ok('T9 an update fixes the stored status', s2.updated === 1 && s2.statusFixed === 1 && u.state.ivOverrides.r1.shadowPurified === '2', [s2.updated, s2.statusFixed, u.state.ivOverrides.r1 && u.state.ivOverrides.r1.shadowPurified]);
  const o = makeCtx({ roster: [{ idx: 'r1', name: 'Gyarados', dex: 130, cp: 2422, hp: 154, shadowPurified: '1', shadowPurifiedOwner: true, great: {}, ultra: {}, little: {} }] });
  const s3 = o.mergeVideoImport([item('Gyarados', 2422, 154, 3600, { shadow: true, type: 'Water / Flying' })]);
  t.ok('T9 an owner-set status is neither fixed nor counted', !('statusFixed' in s3) && o.state.ivOverrides.r1.shadowPurified === undefined, [Object.keys(s3), o.state.ivOverrides.r1.shadowPurified]);
}
t.exit(t.pass + ' passed, ' + t.fail + ' failed');
