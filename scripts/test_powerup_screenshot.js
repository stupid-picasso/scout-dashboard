#!/usr/bin/env node
/**
 * test_powerup_screenshot.js - a screenshot of an owned Pokemon after a power-up: offered as an update only when exactly one owned copy can
 * be the read, saved only on the user's yes, never silently (also with "apply clean reads" on); ambiguous reads offer nothing. The screenshot
 * reader is stubbed (no AI, no network). Chromium, the built index.html.
 * USAGE: FONTCONFIG_FILE=$PWD/scripts/qa/fonts-ci.conf node scripts/test_powerup_screenshot.js     SCOUT_INDEX=<path> tests another build
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  const wait = (ms = 500) => s.page.waitForTimeout(ms);
  // Garchomp at level 30 (the recorded copy) and what the game shows for it at level 35.
  const g = await s.logic(l => {
    const m = l.mechanics, base = m.BASE_STATS[445], at = (ivs, lv) => ({ cp: m.cpFor(base, ivs, lv), hp: m.hpFor(base, ivs[2], lv) });
    return { old: at([15, 14, 13], 30), now: at([15, 14, 13], 35), far: at([2, 3, 4], 30) };
  });
  const garchomp = (idx, extra) => ({ idx, name: 'Garchomp', form: null, dex: 445, cp: g.old.cp, hp: g.old.hp, atkIV: 15, defIV: 14, staIV: 13, lvlMin: 30, lvlMax: 30, quickMove: 'Dragon Tail', chargeMove: 'Outrage', chargeMove2: null, lucky: false, shadowPurified: '0', favorite: true, great: {}, ultra: {}, little: {}, ...(extra || {}) });
  const read = extra => ({ pokemon_name: 'Garchomp', cp: g.now.cp, hp: g.now.hp, fast_move: 'Dragon Tail', charged_move_1: 'Outrage', lucky: false, shadow: false, purified: false, _source: 'vision', ...(extra || {}) });
  const run = async (rows, rec, auto) => {
    await s.logic((l, a) => { l.setState({ roster: a.rows, addedPokemon: [], ivOverrides: {}, removedIds: [], ocrParsed: null, ocrQueue: [], ocrAutoApply: a.auto });
      window.__noPrefetch = true; l.readScreenshotWithVision = async () => a.rec; }, { rows, rec, auto: !!auto });
    await wait(300);
    await s.logic(l => l.handleScreenshotUpload({ name: 'x' })); await wait();
    return s.logic(l => ({ rows: l.effectiveRosterForMatch().map(p => [p.idx, p.cp, p.hp, p.lvlMin, [p.atkIV, p.defIV, p.staIV].join('/'), !!p.favorite]), waiting: !!l.state.ocrParsed, text: document.querySelector('.app-root').innerText }));
  };
  const OLD = [['g1', g.old.cp, g.old.hp, 30, '15/14/13', true]];
  const yes = () => s.page.getByRole('button', { name: /yes, update it/i });
  await s.set({ tab: 'media' });

  // One candidate: offered, nothing written until the tap.
  let r = await run([garchomp('g1')], read(), true);
  t.eq('offered, not applied (auto-apply on)', [r.rows, r.waiting], [OLD, true]);
  t.ok('says which copy', new RegExp('Looks like your Garchomp ' + g.old.cp + ' CP powered up\\. Update it\\?', 'i').test(r.text), r.text.slice(0, 300));
  t.eq('one confirm button', await yes().count(), 1);
  t.ok('44px target', (await yes().boundingBox()).height >= 44);
  await yes().click(); await wait();
  r = await s.logic(l => ({ rows: l.effectiveRosterForMatch().map(p => [p.idx, p.cp, p.hp, p.lvlMin, [p.atkIV, p.defIV, p.staIV].join('/'), !!p.favorite]), waiting: !!l.state.ocrParsed }));
  t.eq('confirmed: same copy, new CP, HP and level; IVs and favourite kept', [r.rows, r.waiting], [[['g1', g.now.cp, g.now.hp, 35, '15/14/13', true]], false]);

  // Cancel writes nothing.
  r = await run([garchomp('g1')], read());
  await s.logic(l => l.cancelOcr()); await wait();
  t.eq('cancel keeps the old record', await s.logic(l => l.effectiveRosterForMatch().map(p => p.cp)), [g.old.cp]);

  // Never offered: ambiguous or contradicting.
  const none = async (name, rows, rec) => {
    const x = await run(rows, rec);
    t.ok(name + ': no offer', !/powered up\. Update it/i.test(x.text) && (await yes().count()) === 0, x.text.slice(0, 200));
    await s.logic(l => l.confirmPowerUp && l.confirmPowerUp()); await wait(200);
    t.eq(name + ': nothing changed', await s.logic(l => l.effectiveRosterForMatch().map(p => p.cp)), rows.map(p => p.cp));
  };
  await none('two identical copies', [garchomp('g1'), garchomp('g2')], read());
  await none('a second copy with unknown IVs', [garchomp('g1'), garchomp('g2', { atkIV: null, defIV: null, staIV: null, cp: 900, hp: 80 })], read());
  await none('a second copy that fits with other moves', [garchomp('g1'), garchomp('g2', { quickMove: 'Mud Shot' })], read());
  await none('different moves', [garchomp('g1')], read({ fast_move: 'Mud Shot' }));
  await none('moves not read', [garchomp('g1')], read({ charged_move_1: undefined }));
  await none('HP not read', [garchomp('g1')], read({ hp: null }));
  await none('CP no level gives', [garchomp('g1')], read({ cp: g.now.cp + 1 }));
  await none('IVs cannot reach it', [garchomp('g1', { atkIV: 2, defIV: 3, staIV: 4, cp: g.far.cp, hp: g.far.hp })], read());
  await none('lower CP than recorded', [garchomp('g1')], read({ cp: g.old.cp - 100 }));
  await none('lucky read, copy is not', [garchomp('g1')], read({ lucky: true }));
  await none('shadow read, copy is not', [garchomp('g1')], read({ shadow: true }));
  await none('other gender', [garchomp('g1', { gender: 'M' })], read({ gender: 'F' }));
  await none('appraisal IVs differ', [garchomp('g1')], read({ attack_iv: 10, defense_iv: 10, stamina_iv: 10 }));

  // A copy that cannot be the one (no level of its IVs gives the read) does not block the offer.
  r = await run([garchomp('g1'), garchomp('g2', { atkIV: 2, defIV: 3, staIV: 4, cp: g.far.cp, hp: g.far.hp })], read());
  t.eq('a ruled-out copy does not block', await yes().count(), 1);
  // A change to the panel is checked again: the offer goes with the numbers it was made for.
  await s.logic(l => l.setState({ ocrParsed: { ...l.state.ocrParsed, cp: l.state.ocrParsed.cp + 1 } })); await wait(300);
  t.eq('edited CP withdraws the offer', await yes().count(), 0);

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.log(e); process.exit(1); });
