#!/usr/bin/env node
/**
 * test_legacy_lock.js - a copy holding a legacy move (Elite TM or event only) is locked from transfer.
 * Needs playwright. Run: node scripts/test_legacy_lock.js [index.html]
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();
const mk = (idx, name, dex, cp, extra) => ({ idx, name, dex, cp, hp: 60, atkIV: 1, defIV: 2, staIV: 1, ivAvg: 4 / 45 * 100,
  lvlMin: 20, lvlMax: 20, ivMeasured: true, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, scanDate: new Date().toISOString().slice(0, 10), ...extra });

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 390, height: 844 });
  const logic = fn => s.page.evaluate('(' + fn + ')(window.__qaFindLogic())');
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  // Altaria: Moonblast is legacy, Sky Attack is not.
  await s.set({ roster: [], cutTarget: 1, addedPokemon: [
    mk('old', 'Altaria', 334, 900, { quickMove: 'Dragon Breath', chargeMove: 'Moonblast' }),
    mk('second', 'Altaria', 334, 901, { quickMove: 'Peck', chargeMove: 'Sky Attack', chargeMove2: 'Moonblast' }),
    mk('plain', 'Altaria', 334, 902, { quickMove: 'Peck', chargeMove: 'Sky Attack' }),
    mk('best', 'Altaria', 334, 1500, { atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 })] });
  await s.recalc();
  const why = await logic("l => Object.fromEntries(l.effectiveRosterForMatch().map(p => [p.idx, l.keepReasons(p)]))");
  t.ok('a legacy move is a keep reason that names it', why.old.includes('Legacy move: Moonblast'), why.old);
  t.ok('as the second charge move too', why.second.includes('Legacy move: Moonblast'), why.second);
  t.ok('a regular move is not', !why.plain.some(x => /^Legacy/.test(x)), why.plain);
  const listed = () => logic('l => l.transferCandidates().map(c => String(c.p.idx))');
  t.ok('neither legacy copy is offered for transfer', !(await listed()).some(i => i === 'old' || i === 'second'), await listed());
  await s.set({ cutUnlock: ['size', 'pvp', 'stars3'] }); await s.recalc();
  t.ok('unlocking groups does not release them', !(await listed()).some(i => i === 'old' || i === 'second'), await listed());
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
