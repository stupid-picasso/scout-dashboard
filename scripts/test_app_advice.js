#!/usr/bin/env node
/**
 * test_app_advice.js - iPhone app: "Professor says" tells the owner what to build and what to leave, and Ready to evolve asks for
 * candy only for the copy worth it. A good copy already evolved means no candy for the others. The web page is unchanged. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const mon = (idx, name, cp, hp, iv, level) => ({ idx, name, cp, hp, dex: name === 'Goomy' ? 704 : 705, type: 'Dragon', lvlMin: level, lvlMax: level, ivs: iv, atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) * 100 / 45, ivMeasured: true });
const BEST = mon(90001, 'Goomy', 401, 72, [12, 13, 13], 15), OTHER = mon(90002, 'Goomy', 537, 84, [13, 12, 13], 20);
// Ranks higher as a Great League Sliggoo (98%, a strong species) than as an Ultra League Goodra.
const STRONG = mon(90004, 'Goomy', 349, 71, [0, 8, 11], 15);
const BUILT = mon(90003, 'Sliggoo', 1499, 120, [12, 13, 13], 26.5);

const open = async native => {
  const s = await session({ feed: false, width: 402, height: 874, init: native ? () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; } : undefined });
  await s.load(CSV); await s.page.waitForTimeout(2000);
  return s;
};
const add = async (s, mons) => {
  await s.logic((l, mons) => l.setState({ addedPokemon: mons, candyInventory: { goomy: { candy: 87 }, sliggoo: { candy: 87 } } }), mons);
  await s.page.waitForTimeout(600);
};
const queue = s => s.logic(l => l.evolveQueue().filter(r => r.p.idx > 90000).map(r => r.p.idx));
const card = async (s, idx) => {
  await s.logic((l, idx) => l.openDetail(l.effectiveRosterForMatch().find(p => p.idx === idx)), idx);
  await s.page.waitForTimeout(1200);
  return s.page.evaluate(() => {
    const sheet = document.querySelector('[aria-label="Pokemon details"]'), c = sheet.querySelector('[data-professor-says]');
    const button = [...sheet.querySelectorAll('button')].find(b => /^[LGUM]-(build|done)$/i.test(b.textContent.trim())), mark = sheet.querySelector('[data-dt-mark]');
    return { text: c ? c.innerText : '', tags: !!button && button.offsetHeight > 0, mark: !!mark && mark.offsetHeight > 0 };
  });
};

(async () => {
  let s = await open(true);
  await add(s, [BEST, OTHER]);
  t.eq('the short evolve list asks no candy for a weaker species', await queue(s), []);
  let c = await card(s, 90001);
  t.ok('the best copy: built for the league where it ranks higher, and told what is missing', /You should save candy/.test(c.text) && /Ultra League as Goodra/.test(c.text) && /Candy needed: 89 more/.test(c.text), c.text);
  t.eq('the tags and the can\u2019t-evolve box are folded away', [c.tags, c.mark], [false, false]);
  await s.page.locator('[data-dt-head]').click(); await s.page.waitForTimeout(300);
  t.eq('no tag buttons any more; the row still opens the can\u2019t-evolve box', await s.page.evaluate(() => ['[data-dt-build] button', '[data-dt-mark]'].map(x => document.querySelector(x).offsetHeight > 0)), [false, true]);
  c = await card(s, 90002);
  t.ok('the other copy: do not power up, and which one to use', /Do not power up/.test(c.text) && /CP 401/.test(c.text), c.text);
  await add(s, [STRONG, OTHER]);
  t.eq('only the copy worth it is asked to evolve', await queue(s), [90004]);
  c = await card(s, 90004);
  t.ok('a strong species in its better league, with the candy still missing', /Great League as Sliggoo/.test(c.text) && /Candy needed: 16 more/.test(c.text), c.text);
  await add(s, [BEST, OTHER, BUILT]);
  c = await card(s, 90001);
  t.ok('a built one holds Great League, so this copy is for Ultra only', /Ultra League as Goodra/.test(c.text) && !/Great League/.test(c.text), c.text);
  c = await card(s, 90002);
  t.ok('and the weaker copy stays left alone', /Do not power up/.test(c.text), c.text);
  // A weaker species still gets its best copy built, in the one league where it ranks higher.
  const pink = (idx, name, cp, hp, iv, level) => ({ ...mon(idx, name, cp, hp, iv, level), dex: name === 'Chansey' ? 113 : 242, type: 'Normal' });
  await add(s, [pink(90011, 'Chansey', 43, 81, [0, 13, 1], 2), pink(90012, 'Blissey', 880, 263, [0, 1, 13], 13)]);
  await s.logic(l => l.setState({ candyInventory: { chansey: { candy: 506, xlCandy: 47 }, blissey: { candy: 506, xlCandy: 47 } } })); await s.page.waitForTimeout(600);
  c = await card(s, 90011);
  t.ok('the best in the bag: built for Ultra, not Great', /Ultra League as Blissey/.test(c.text) && !/Great League/.test(c.text), c.text);
  t.ok('and it says the XL candy that is missing', /You should save candy/.test(c.text) && /XL candy needed: 5 more/.test(c.text), c.text);
  c = await card(s, 90012);
  t.ok('the second best is left alone', /Do not power up/.test(c.text) && /Chansey CP 43/.test(c.text), c.text);
  // A built copy is a stand-in when another ranks a point or more higher, even if that one's other league rank is higher still.
  const fairy = (idx, name, cp, hp, iv, level) => ({ ...mon(idx, name, cp, hp, iv, level), dex: name === 'Clefairy' ? 35 : 36, type: 'Fairy' });
  await add(s, [fairy(90021, 'Clefairy', 170, 60, [2, 15, 15], 6), fairy(90022, 'Clefable', 1497, 143, [15, 15, 15], 21.5), fairy(90023, 'Clefable', 1091, 127, [0, 15, 15], 17)]);
  await s.logic(l => l.setState({ candyInventory: { clefairy: { candy: 418, xlCandy: 0 }, clefable: { candy: 418, xlCandy: 0 } } })); await s.page.waitForTimeout(600);
  c = await card(s, 90021);
  t.ok('the higher ranked one is built for Great, with the built one as stand-in', /Great League as Clefable/.test(c.text) && /use your Clefable CP 1497/.test(c.text) && !/Do not power up/.test(c.text), c.text);
  c = await card(s, 90022);
  t.ok('the built one, its moves not read yet: build, and it says which ranks higher', /Read its moves/.test(c.text) && /Clefairy CP 170 ranks higher/.test(c.text), c.text);
  // The tag is the app's own, and a copy is done only with its recommended moves.
  const moves = await s.logic(l => { const x = l.mechanics.pvpMovesetFor('Clefable', false, 'great'); return [x.fast, ...x.charged]; });
  const known = mon => ({ ...mon, quickMove: moves[0], chargeMove: moves[1], chargeMove2: moves[2] });
  await add(s, [known(fairy(90031, 'Clefable', 1497, 143, [15, 15, 15], 21.5))]);
  c = await card(s, 90031);
  t.ok('built and with its moves: done', /It is ready/.test(c.text) && /Great \u00b7 done/.test(c.text), c.text);
  await add(s, [{ ...fairy(90032, 'Clefable', 1497, 143, [15, 15, 15], 21.5), quickMove: 'pound' }]);
  c = await card(s, 90032);
  t.ok('a wrong move keeps it at build', /Great \u00b7 build/.test(c.text) && /Get the recommended move/.test(c.text) && !/It is ready/.test(c.text), c.text);
  // Transfer lists: one best copy per species per league; a second best, a high IV or a lone "rising" or "96%" no longer works alone.
  const SPARE = mon(90005, 'Goomy', 300, 60, [14, 3, 4], 10), HIGH = { ...mon(90006, 'Goomy', 290, 58, [14, 2, 3], 9), dynamax: true };
  await add(s, [BEST, OTHER, SPARE, HIGH]);
  const rules = await s.logic(l => {
    const r = l.effectiveRosterForMatch();
    l.state.cutTarget = 1;
    const ctx = l.keepContext(r), why = id => l.keepReasons(r.find(p => p.idx === id), ctx);
    const all = r.flatMap(p => l.keepFull(p, ctx).all);
    const species = [...new Set(r.map(p => p.name + '|' + (p.form || '')))];
    return { best: why(90001).length > 0, spare: why(90005), strings: l.transferCandidates().map(c => c.p.idx), held: l.heldForCheck().map(p => p.idx),
      weak: all.filter(x => /^(Good IV with known moves|PvP rank 96|Rising: |Best (Great|Ultra) League copy)/.test(x)),
      lost: species.filter(k => !r.some(p => p.name + '|' + (p.form || '') === k && l.keepReasons(p, ctx).length)) };
  });
  t.eq('the copy the card wants is kept, a spare is not', [rules.best, rules.spare], [true, []]);
  t.eq('a Dynamax spare is held out of the transfer strings for a second look', [rules.strings.includes(90005), rules.strings.includes(90006), rules.held.includes(90006)], [true, false, true]);
  t.eq('the three weak reasons keep nothing', rules.weak, []);
  t.eq('no species loses its last copy', rules.lost, []);
  t.eq('no page errors', s.errors, []);
  await s.close();
  s = await open(false);
  await add(s, [BEST, OTHER]);
  t.eq('web page: every copy that can evolve is still listed', (await queue(s)).includes(90001), true);
  c = await card(s, 90002);
  t.eq('web page: no card, tags as before', c, { text: '', tags: true, mark: false });
  await s.close(); await close();
  t.exit();
})();
