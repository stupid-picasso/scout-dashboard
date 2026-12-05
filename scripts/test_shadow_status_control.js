#!/usr/bin/env node
/**
 * test_shadow_status_control.js - the SHADOW STATUS control on the detail sheet: Normal / Shadow / Purified buttons that set the status by hand.
 * On the real method source.
 *   T1 the control is wired into the detail sheet (template block, the three buttons, the current one highlighted) and the PURIFY block stays
 *   T2 each button saves the status and the owner marker, and nothing else: no IV, level, stardust, candy or move change; saved at once
 *   T3 after the patch the app's own status rules agree (isShadow / isPurified), so purified rules, the chip and the aura follow
 *   T4 the owner marker survives a later import that says shadow, and the auto fix leaves a marked row alone
 *   T5 a bad code is ignored
 * USAGE: node scripts/test_shadow_status_control.js [path to the app source]
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.argv[2] || process.env.IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();
const DUST = 'powerUp' + 'Dust';

function method(name) {
  const re = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!re) return null;
  const open = re.index + re[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...re[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const NAMES = ['setShadowStatus', 'isShadow', 'isPurified', 'shadowStatusOf', 'statusCode', 'fittingShadowStatus', 'inferShadowStatus', 'applyOwnerStatus', 'statusFixNote',
  'baseStatCandidates', 'cpAssess', 'recoverItemCp', 'readItems', 'matchRecord', 'solveIvs', 'ivPatchFor', 'diffRecord', 'updatePatch', 'newRecord', 'mergeCandy', 'commitImport',
  'mergeVideoImport', 'knownSpread', 'isRemoved', 'shinyPatch', 'maxPatch', 'emptyLeague', 'candyKey', 'candyLocked'];
function makeCtx(roster) {
  const ctx = {
    mechanics: m, patches: [], hapticCalls: 0,
    state: { ivOverrides: {}, candyInventory: {}, typeTable: {}, addedPokemon: [], roster: roster || [], removedIds: [] },
    setState(u) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); }, setStardust() {},
    haptic() { this.hapticCalls++; },
    patchMon(idx, patch, o) { this.patches.push({ idx, patch, o }); this.state.ivOverrides[idx] = { ...(this.state.ivOverrides[idx] || {}), ...patch }; },
    logMegaScans() {}, noteMaxParticles() {}, coalesceFragments: items => items,
    effectiveRosterForMatch() { return this.state.roster.map(p => ({ ...p, ...(this.state.ivOverrides[p.idx] || {}) })); },
    importCheck: () => [], holdImportItems() {}, removedIdsWithout: (rec, ids) => ids, littleCupEligible: () => true, _gateBypass: true
  };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}

// T1 the wiring
t.ok('T1 template has the SHADOW STATUS block bound to detail.statusControl', /detail\.statusControl\.title/.test(SRC) && /detail\.statusControl\.buttons/.test(SRC) && /onClick="\{\{ tb\.onClick \}\}"/.test(SRC));
const ctl = SRC.slice(SRC.indexOf('statusControl: (() => {'), SRC.indexOf('purify: (() => {'));
t.ok('T1 detail data builds statusControl with SHADOW STATUS and the three buttons', /SHADOW STATUS/.test(ctl) && /'NORMAL'/.test(ctl) && /'SHADOW'/.test(ctl) && /'PURIFIED'/.test(ctl) && /setShadowStatus\(p, code\)/.test(ctl), ctl.slice(0, 200));
t.ok('T1 the current status is highlighted', /cur === code \?/.test(ctl));
t.ok('T1 the PURIFY block (applyPurify) is still there', /PURIFY<\/span>/.test(SRC) && /detail\.purify\.onPurify/.test(SRC) && /applyPurify\(/.test(SRC));

// T2 each button
const gya = () => ({ idx: 'g1', name: 'Gyarados', dex: 130, cp: 2422, hp: 154, atkIV: 15, defIV: 15, staIV: 15, lvlMin: 25, lvlMax: 25, [DUST]: 3600, dust: 3600, candy: 100,
  quickMove: 'Dragon Breath', chargeMove: 'Return', chargeMove2: null, shadowPurified: '1' });
['0', '1', '2'].forEach(code => {
  const c = makeCtx([gya()]);
  c.setShadowStatus(gya(), code);
  const call = c.patches[0];
  t.ok('T2 button ' + code + ' patches the status and the owner marker only', call && call.idx === 'g1' && JSON.stringify(Object.keys(call.patch).sort()) === JSON.stringify(['shadowPurified', 'shadowPurifiedOwner']) && call.patch.shadowPurified === code && call.patch.shadowPurifiedOwner === true, call);
  t.ok('T2 button ' + code + ' saves at once', call && call.o && call.o.push === 'now', call && call.o);
  const after = c.effectiveRosterForMatch()[0], before = gya();
  const same = ['atkIV', 'defIV', 'staIV', 'lvlMin', 'lvlMax', 'cp', 'hp', 'dust', 'candy', 'quickMove', 'chargeMove', 'chargeMove2', DUST].every(k => after[k] === before[k]);
  t.ok('T2 button ' + code + ' leaves IVs, level, dust, candy and moves alone', same, after);
  t.ok('T3 isShadow / isPurified follow code ' + code, c.isShadow(after) === (code === '1') && c.isPurified(after) === (code === '2'), [c.isShadow(after), c.isPurified(after)]);
});

// T4 the marker survives a later import that says shadow (and the fix leaves it alone)
{
  const c = makeCtx([gya()]);
  c.setShadowStatus(gya(), '0');
  const read = () => ({ name: 'Gyarados', dex: 130, cp: 2422, hp: 154, [DUST]: 3600, shadow: true, type: 'Water / Flying' });
  const s = c.mergeVideoImport([read()]);
  t.ok('T4 the import matched the row', s.updated === 1 && s.inserted === 0, [s.updated, s.inserted]);
  const now = c.effectiveRosterForMatch()[0];
  t.ok('T4 Normal survives an import that reads shadow', now.shadowPurified === '0' && now.shadowPurifiedOwner === true, [now.shadowPurified, now.shadowPurifiedOwner]);
  t.ok('T4 no status fix is reported for it', !('statusFixed' in s), Object.keys(s));
  c.setShadowStatus(gya(), '2');
  c.mergeVideoImport([{ ...read(), shadow: false }]);
  t.ok('T4 Purified survives an import that reads nothing', c.effectiveRosterForMatch()[0].shadowPurified === '2');
  c.mergeVideoImport([read()]);
  t.ok('T4 and one that reads shadow', c.effectiveRosterForMatch()[0].shadowPurified === '2' && c.effectiveRosterForMatch()[0].shadowPurifiedOwner === true);
  // a row the owner never touched still follows the import
  const d = makeCtx([gya()]);
  d.mergeVideoImport([{ name: 'Gyarados', dex: 130, cp: 2422, hp: 154, shadow: true, type: 'Water / Flying' }]);
  t.ok('T4 control: an unmarked row is still updated by the import', d.state.ivOverrides.g1 && d.state.ivOverrides.g1.shadowPurified === '1', d.state.ivOverrides.g1);
}

// T5 a bad code
{
  const c = makeCtx([gya()]);
  c.setShadowStatus(gya(), '3'); c.setShadowStatus(gya(), 1); c.setShadowStatus(null, '1'); c.setShadowStatus({ name: 'x' }, '1');
  t.ok('T5 bad codes or records change nothing', c.patches.length === 0, c.patches);
}
t.exit(t.pass + ' passed, ' + t.fail + ' failed');
