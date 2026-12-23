#!/usr/bin/env node
/**
 * test_r11_small.js - audit r11, small wording and display fixes, on the real page (Chromium).
 * USAGE: node scripts/test_r11_small.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false, sentenceCase: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r11-'));
  const base = fs.readFileSync(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'), 'utf8').trimEnd().split('\n');
  const cols = base[0].split(',').length;
  const row = x => { const a = x.split(','); while (a.length < cols) a.push(''); return a.join(','); };
  const csv = path.join(dir, 'r.csv');
  fs.writeFileSync(csv, base.concat([
    row('9001,Hydreigon,,635,M,3827,180,14,15,13,93.3,42,42,Bite,Brutal Swing,Dragon Pulse'),
    row('9002,Pawniard,,624,M,,60,1,2,3,13.3,10,10,Scratch,Night Slash,')
  ]).join('\n') + '\n');
  await s.load(csv); await s.recalc();
  const wait = (ms = 600) => s.page.waitForTimeout(ms);
  const set = async o => { await s.set(o); await wait(); };
  const main = () => s.page.evaluate(() => document.querySelector('.app-root').innerText);

  // Events-3: the date placeholder is not a stale date
  t.eq('event date placeholder', await s.page.evaluate(() => [...document.querySelectorAll('input')].map(i => i.placeholder).filter(p => /^Date \(optional\)/.test(p)).filter(p => /18 Oct/.test(p)).length), 0);

  // F: lucky and trade-away cards show the CP
  const cards = await s.logic(l => {
    const [a, b] = l.effectiveRosterForMatch().filter(p => p.cp);
    const real = l.tradeAdvice;
    l.tradeAdvice = () => ({ lucky: [{ p: a, floor: 3, gain: 9 }], dupes: [{ loser: a, winner: b, loserRank: 10, winnerRank: 90 }] });
    const v = l.renderVals(); l.tradeAdvice = real;
    return { cp: a.cp, lucky: v.tradeLuckyRows[0].line, dupe: v.tradeDupeRows[0].line };
  });
  t.ok('lucky card starts with the CP', cards.lucky.startsWith(cards.cp + ' CP \u00b7 lowest IV is 3'), cards.lucky);
  t.ok('trade-away card starts with the CP', cards.dupe.startsWith(cards.cp + ' CP \u00b7 beaten by your'), cards.dupe);

  // H: no "null CP" anywhere a Pokemon with no CP is named
  const nullCp = await s.logic(l => {
    const roster = l.effectiveRosterForMatch(), p = roster.find(x => x.name === 'Pawniard' && !x.cp);
    const was = { ...l.state };
    const out = [];
    l.state.bestIvSel = 624; l.state.bestIvForm = 'normal'; l.state.bestIvShadow = false;
    out.push(JSON.stringify(l.bestIvVals().bestIvCopies));
    l.state.dtSel = 624; l.state.dtForm = 'normal'; l.state.dtShadow = false;
    out.push(JSON.stringify(l.dittoVals().dtCopies));
    const kb = l.keeperBatches; l.keeperBatches = () => ({ total: 1, batches: [], manual: [{ p }] });
    out.push(l.bulkStringVals(null).keeperManual); l.keeperBatches = kb;
    Object.assign(l.state, was);
    return out;
  });
  t.ok('Best IV, Ditto and keeper lists name it "CP unknown"', nullCp.every(x => /Pawniard[^"]*CP unknown/.test(x) && !/null CP/.test(x)), nullCp.map(x => String(x).slice(0, 120)));
  const src = fs.readFileSync(path.join(REPO, process.env.SCOUT_SRC || 'Scout Dashboard.dc.html'), 'utf8');
  t.eq('no unguarded "<name> <cp> CP" label is left', (src.match(/name \+ ' ' \+ [\w.]*\.cp \+ ' CP/g) || []).length, 0);

  // I: "Data inconsistent" names the field
  const inc = await s.logic(l => {
    const R = l.effectiveRosterForMatch(), p = R.find(x => x.name === 'Hydreigon');
    return l.keepReasons({ ...p, ivAvg: 5 }, l.keepContext(R)).filter(x => /^Data inconsistent/.test(x));
  });
  t.eq('a wrong IV average is named', inc, ['Data inconsistent: check the IV average']);

  // M: queue reason and the protected count
  const q = await s.logic(l => {
    const p = { ...l.effectiveRosterForMatch().find(x => x.name === 'Hydreigon'), idx: 'x1', ivAvg: 80, great: { rankPct: 96 }, cp: 1400, ultra: null, little: null };
    const g = { by: new Map(), gone: new Set(), kind: () => 'k' };
    return { reason: l.queueReason({ p, why: 'No league, raid or rarity value' }, g), split: l.bulkStringVals(null).bulkSplitText };
  });
  t.ok('a 95%+ rank does not read "No league"', q.reason.startsWith('Its species is not used in leagues or raids \u00b7 best rank Great 96%'), q.reason);
  t.ok('the protected count says it is part of the locked ones', /\d+ of the locked ones are held only by top IV 98%\+, best league or Master S protection\./.test(q.split) && !/ protected: /.test(q.split), q.split);

  // J: Favourites chip
  await set({ tab: 'roster', rosterFilter: 'all' });
  const chip = s.page.locator('.app-root button, .app-root [role=button]').filter({ hasText: /^favourite$/i });
  t.eq('Box has a Favourite chip', await chip.count(), 1);
  if (await chip.count()) {
    await chip.click(); await wait();
    const got = await s.logic(l => ({ filter: l.state.rosterFilter, favs: l.effectiveRosterForMatch().filter(p => p.favorite).length }));
    const text = await main();
    t.ok('it filters to favourites', got.filter === 'favorite' && got.favs > 0 && new RegExp('\\b' + got.favs + ' of \\d+', 'i').test(text), { got, head: text.slice(0, 300) });
  }

  // Raid-1, Raid-4, Raid-3
  const raid = await s.logic(l => {
    const R = l.effectiveRosterForMatch(), [a, b, c] = R.filter(p => p.cp);
    const mk = (p, mega) => ({ p, mega, dps: 10, fast: 'x', charged: 'y', level: 20, exact: true, incoming: 1, eff: 1, cost: null });
    const real = l.raidCounters;
    l.raidCounters = () => [mk({ ...a, form: 'alola' }, ''), mk(b, ''), mk(b, 'Mega ' + b.name), mk(c, '')];
    const v = l.renderVals(); l.raidCounters = real;
    return { a: a.name, top: v.raidTop.map(x => x.name), rows: v.raidRows.map(x => x.name), party: v.raidParty.map(x => x.name), b: b.name, c: c.name };
  });
  t.eq('a regional form is in the raid row name', [raid.rows[0], raid.top[0], raid.party[0]], Array(3).fill(raid.a + ' (alola)'));
  t.eq('"Your best right now" lists one copy once', raid.top.slice(1), [raid.b, raid.c]);
  await set({ tab: 'raid', raidBossTypes: ['Dragon'], raidBossName: 'Rayquaza' });
  t.ok('the raid list says how it is ordered', /Ordered by DPS and how long it survives this boss\./.test(await main()));

  // Max-1, Max-2
  const max = await s.logic(l => {
    const p = { name: 'Metagross', dex: 376 };
    return { capable: l.isMaxCapable(p), un: l.maxTagFor(p), ok: l.maxTagFor({ ...p, maxAttackLevel: 1 }) };
  });
  t.eq('an unconfirmed species reads MAX?, a confirmed one MAX', [max.capable, max.un, max.ok], [true, 'MAX?', 'MAX']);
  t.ok('the planner says how to confirm', src.includes('Scan your Max Pokemon, or tap each one you know can Dynamax.'));

  // Settings-1: trainer level far below the roster's highest level (50)
  await set({ tab: 'home', trainerLevel: 20 });
  const top = await s.logic(l => Math.max(...l.effectiveRosterForMatch().map(p => p.lvlMin || 0)));
  t.ok('a low trainer level is flagged', (await main()).includes('Your roster has a level ' + top + ' Pokemon. Set your trainer level.'), top);
  await set({ trainerLevel: 50 });
  t.ok('no flag once it fits', !/Set your trainer level\./.test(await main()));

  // Recs-5: queue larger than the cut list is explained
  await s.set({ cutTarget: 1 }); await wait();
  const cut = await s.logic(l => {
    const real = l.sqCandidates; l.sqCandidates = () => Array(500).fill(0).map((_, i) => ({ p: { idx: 'z' + i }, why: '' }));
    const h = l.renderVals().cutPlan.headline; l.sqCandidates = real; return h;
  });
  t.ok('the cut plan explains the bigger Transfer list', cut.endsWith(' The Transfer list also holds Pokemon it lets go for other reasons: beaten or replaced by a better copy, spare, or of no league, raid or rarity value.'), cut);

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
