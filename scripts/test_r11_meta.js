#!/usr/bin/env node
/**
 * test_r11_meta.js - audit r11 work package 8:
 *   P4  a "Best Buddy" toggle: the copy is ranked and simulated at level 51, the mark survives a reload and a CSV re-import
 *   RN  raid boss names written before the species ("Origin Dialga", "Crowned Zacian", "Black Kyurem", "Armored Mewtwo")
 *   N2  the Max attacker list on the raid screen can confirm a CHECK row, or mark the shown ones as not able to Dynamax (with undo)
 *   ML  Max planner rows set the Max Attack level (1 to 3)
 *   node scripts/test_r11_meta.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');

const SRC = readSrc();
const m = loadMechanics();
const t = checker();

const names = ['pvpCapOf', 'atCap', 'pvpSimMu', 'pvpFormName', 'raidBossTarget', 'maxConfirmed'];
const Sim = makeClass(SRC, names);
const make = (mech) => Object.assign(new Sim(), {
  mechanics: mech || m, state: { pvpMaxLevel: 50 }, ivsOf: p => [p.atkIV, p.defIV, p.staIV], isShadow: () => false,
  gradeBaseFor: p => m.BASE_STATS[p.dex]
});

// ---- P4: the simulator fights a best buddy at level 51 ----
{
  const p = { idx: 1, name: 'Mewtwo', dex: 150, atkIV: 15, defIV: 15, staIV: 15, quickMove: 'Confusion', chargeMove: 'Psystrike', chargeMove2: 'Shadow Ball' };
  const ctx = make();
  const level = q => { const r = ctx.pvpSimMu(q, 'master'); return r && r.f.level; };
  t.eq('P4 a plain copy is simulated at the Settings cap', level(p), 50);
  t.eq('P4 the same copy as best buddy is simulated at 51, not served from the cache', level({ ...p, bestBuddy: true }), 51);
  t.eq('P4 and switching it off goes back to 50', level(p), 50);
}

// ---- raid boss names ----
{
  const ctx = make();
  const types = n => { const r = ctx.raidBossTarget(n); return r ? r.types.join('/') : null; };
  t.eq('RN Crowned Zacian takes the crowned types', types('Crowned Zacian'), 'Fairy/Steel');
  t.eq('RN Crowned Zamazenta takes the shield form', types('Crowned Zamazenta'), 'Fighting/Steel');
  t.eq('RN Origin Dialga', types('Origin Dialga'), 'Steel/Dragon');
  t.eq('RN Origin Giratina', types('Origin Giratina'), 'Ghost/Dragon');
  t.eq('RN Black Kyurem', types('Black Kyurem'), 'Dragon/Ice');
  t.eq('RN White Kyurem', types('White Kyurem'), 'Dragon/Ice');
  t.eq('RN Therian Landorus', types('Therian Landorus'), 'Ground/Flying');
  t.eq('RN Armored Mewtwo', types('Armored Mewtwo'), 'Psychic');
  t.eq('RN the label keeps the full name', ctx.raidBossTarget('Crowned Zacian').name, 'Crowned Zacian');
  t.eq('RN plain Zacian is unchanged', types('Zacian'), 'Fairy');
  t.eq('RN an unknown name is still unknown', types('Origin Zzz'), null);
}

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
  const s = await session({ feed: false, width: 390, height: 844 });
  await s.load(CSV);
  const wait = ms => s.page.waitForTimeout(ms);
  const btn = name => s.page.getByRole('button', { name, exact: true });

  // P4 in the app
  const id = await s.logic(l => { const p = l.effectiveRosterForMatch().find(q => l.ivsOf(q) && l.baseStatsOf(q)); l.openDetail(p); return { idx: p.idx, name: p.name, cp: p.cp }; });
  await wait(600);
  const buddy = btn('Best Buddy');
  t.eq('P4 the detail sheet has a Best Buddy toggle', await buddy.count(), 1);
  if (await buddy.count()) {
    const box = await buddy.boundingBox();
    t.ok('P4 the toggle is a 44px target', Math.round(box.height) >= 44, box);
    t.eq('P4 it starts off', await buddy.getAttribute('aria-pressed'), 'false');
    await buddy.click(); await wait(800);
    t.eq('P4 it turns on', await buddy.getAttribute('aria-pressed'), 'true');
    const cap = () => s.logic((l, w) => { const p = l.effectiveRosterForMatch().find(q => q.name === w.name && q.cp === w.cp); return [!!p.bestBuddy, l.pvpCapOf(p)]; }, id);
    t.eq('P4 the copy now ranks at 51', await cap(), [true, 51]);
    await wait(2500);
    await s.page.reload(); await s.page.waitForFunction(() => { const l = window.__qaFindLogic && window.__qaFindLogic(); return l && (l.state.roster || []).length > 0; }, null, { timeout: 30000 });
    t.eq('P4 the mark survives a reload', await cap(), [true, 51]);
    const text = fs.readFileSync(CSV, 'utf8');
    await s.logic((l, csv) => { l.importCsvText(csv, 'again.csv'); }, text);
    await wait(500);
    await btn('REPLACE').click(); await wait(1500);
    t.eq('P4 the mark survives a CSV re-import', await cap(), [true, 51]);
    t.eq('P4 and only that copy has it', await s.logic(l => l.effectiveRosterForMatch().filter(p => p.bestBuddy).length), 1);
  }

  // N2 + Max levels
  await s.go('BATTLE').catch(() => {});
  await s.logic(l => { l.setState({ detailPoke: null }); l.openRaidVs(l.raidBossTarget('Mewtwo')); });
  await wait(1500);
  const sec = s.page.locator('section[aria-label="Max Battle attackers"]');
  const marks = () => s.logic(l => Object.values(l.state.ivOverrides || {}).reduce((a, o) => [a[0] + (o.dynamax === true ? 1 : 0), a[1] + (o.dynamax === false ? 1 : 0)], [0, 0]));
  const rows = await sec.getByRole('button', { name: 'This one can Dynamax' }).count();
  t.ok('N2 CHECK rows of the attacker list have a confirm button', rows > 0, rows);
  if (rows) {
    await sec.getByRole('button', { name: 'This one can Dynamax' }).first().click(); await wait(800);
    t.eq('N2 it confirms that one copy', (await marks())[0], 1);
    const left = await sec.getByRole('button', { name: 'This one can Dynamax' }).count();
    await sec.getByRole('button', { name: 'None of these can Dynamax' }).click(); await wait(800);
    t.eq('N2 "None of these" marks exactly the CHECK rows shown, never the confirmed one', await marks(), [1, left]);
    await btn('Undo').click(); await wait(800);
    t.eq('N2 and Undo takes it back', await marks(), [1, 0]);
  }
  const plan = s.page.locator('section[aria-label="Max planner"]');
  const lv = plan.getByRole('button', { name: /^Max Attack level 2 for / });
  t.ok('ML planner rows have a level control', await lv.count() > 0);
  if (await lv.count()) {
    const label = await lv.first().getAttribute('aria-label');
    const box = await lv.first().boundingBox();
    t.ok('ML the control is a 44px target', Math.round(box.height) >= 44 && Math.round(box.width) >= 44, box);
    await lv.first().click(); await wait(800);
    t.eq('ML it writes the Max Attack level', await s.logic(l => Object.values(l.state.ivOverrides || {}).filter(o => o.maxAttackLevel === 2).length), 1);
    t.eq('ML and shows it as selected', await plan.getByRole('button', { name: label, exact: true }).getAttribute('aria-pressed'), 'true');
  }
  t.eq('no page errors', s.errors, []);
  await s.close();
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
