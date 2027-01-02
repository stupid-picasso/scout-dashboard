#!/usr/bin/env node
// iPhone app: Box, Clean up, Battle and a Pokemon's page share one page look; the website is unchanged.
const path = require('path');
const { session, close } = require('./qa/qa_lib');
let bad = 0;
const ok = (name, cond, got) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' -> ' + JSON.stringify(got))); if (!cond) bad++; };
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

async function open(init) {
  const s = await session({ feed: false, width: 393, height: 852, init, sentenceCase: true }), p = s.page;
  await s.load(path.join(__dirname, 'fixtures/qa_roster.csv')); await p.waitForTimeout(3000);
  const tab = async n => { await p.locator('nav[aria-label=Main] button').filter({ hasText: new RegExp(n, 'i') }).first().click(); await p.waitForTimeout(1500); };
  const section = async n => { await p.getByRole('group', { name: 'Section' }).getByRole('button', { name: n }).click(); await p.waitForTimeout(2000); };
  return { s, p, tab, section };
}

(async () => {
  const { s, p, tab, section } = await open(native);
  const h = await p.evaluateHandle(() => window.__qaFindLogic());
  const look = key => p.evaluate(k => { const n = document.querySelector('[data-look="' + k + '"]'); return n ? { text: n.textContent, top: Math.round(n.getBoundingClientRect().top) } : null; }, key);
  const top = sel => p.evaluate(q => Math.round(document.querySelector(q).getBoundingClientRect().top), sel);

  await tab('Box');
  const box = await look('box');
  ok('the Box has the headline and the number of Pokemon', box && /at a glance/.test(box.text) && box.text.includes('64'), box);
  const search = await p.evaluate(() => Math.round(Array.from(document.querySelectorAll('[role=main] input, [role=main] button')).find(e => /search/i.test(e.getAttribute('aria-label') || e.textContent || e.placeholder)).getBoundingClientRect().top));
  ok('the headline is above the search and sort row', box && box.top < search, { head: box && box.top, search });

  await section(/clean up/i);
  const clean = await look('clean');
  const want = await h.evaluate(c => ({ all: c.effectiveRosterForMatch().length, cut: c.transferCandidates().length, held: c.heldForCheck().length }));
  ok('Clean up shows the app’s own counts', clean && clean.text.includes(want.cut + 'To transfer') && clean.text.includes(want.held + 'Check first') && clean.text.includes((want.all - want.cut - want.held) + 'Kept'), { clean: clean && clean.text, want });

  await section(/^pokemon/i);
  await p.locator('.rg-grid > *').first().click(); await p.waitForTimeout(2500);
  const mon = await look('mon');
  const first = await h.evaluate(c => { const q = c.effectiveRosterForMatch().find(x => x.idx === c.state.detailPoke.idx); return { name: q.name, cp: q.cp, iv: q.atkIV + ' / ' + q.defIV + ' / ' + q.staIV }; });
  ok('a Pokemon’s page starts with its name, CP and IVs', mon && mon.text.startsWith(first.name) && mon.text.includes('CP ' + first.cp) && mon.text.includes(first.iv), { mon, first });
  ok('that summary is on screen without scrolling', mon && mon.top > 0 && mon.top < 300, mon && mon.top);
  ok('the old large picture is not drawn twice', await p.evaluate(() => document.querySelector('[role=dialog] [data-dt-art]').offsetHeight === 0), null);
  const churn = await p.evaluate(() => new Promise(done => { let n = 0; const o = new MutationObserver(l => { n += l.length; }); o.observe(document.querySelector('[role=dialog]'), { childList: true, subtree: true }); setTimeout(() => { o.disconnect(); done(n); }, 2000); }));
  ok('the page is not redrawn over and over', churn < 5, churn);
  // PvP IVs: every number is the app's own rank of that spread, for the species and what it evolves into.
  await h.evaluate(c => { const q = c.effectiveRosterForMatch().find(x => x.name === 'Pikachu'); c.setState({ detailPoke: Object.assign({}, c.state.detailPoke, { idx: q.idx }) }); });
  await p.waitForTimeout(1500);
  const table = () => p.evaluate(() => Array.from(document.querySelectorAll('.look-ivs tr')).slice(1).map(r => Array.from(r.children).map(td => td.textContent)));
  const rows = await table();
  const pika = await h.evaluate(c => { const m = window.PokemonMechanics, q = c.effectiveRosterForMatch().find(x => x.name === 'Pikachu'); return ['great', 'ultra', 'master'].map(k => { const r = m.dittoRankOf(m.BASE_STATS[25], [q.atkIV, q.defIV, q.staIV], k, false); return r.pct.toFixed(1) + '%#' + r.rank; }); });
  ok('PvP IVs lists Pikachu and Raichu', rows.length === 2 && rows[0][0] === 'Pikachu' && /Raichu/.test(rows[1][0]), rows);
  ok('its numbers are the app’s own ranks', rows[0] && rows[0].slice(1).join() === pika.join(), { rows: rows[0], pika });
  ok('a stage already over a league’s CP says so', rows[1] && rows[1][1] === 'over the CP', rows[1]);
  ok('one cell at most is shaded', await p.locator('.look-ivs button.best').count() <= 1, null);
  await p.locator('.look-ivs button').first().click();
  const cost = await p.locator('.look-ivs').innerText();
  ok('a tap says what that number costs', /Great, as Pikachu: CP \d+ at level [\d.]+/.test(cost), cost.slice(-160));
  await h.evaluate(c => { const r = c.effectiveRosterForMatch(); c.setState({ detailPoke: Object.assign({}, c.state.detailPoke, { idx: r[r.length - 1].idx }) }); });
  await p.waitForTimeout(1500);
  const last = await h.evaluate(c => { const r = c.effectiveRosterForMatch(); return r[r.length - 1].name; });
  const next = await look('mon');
  ok('the summary follows to another Pokemon', next && next.text.startsWith(last), { next: next && next.text.slice(0, 60), last });
  await p.keyboard.press('Escape'); await p.waitForTimeout(800);

  await tab('Battle'); await p.waitForTimeout(1500);
  const battle = await look('battle');
  ok('Battle has the headline', battle && /Built from your box/.test(battle.text), battle);
  // The best team as three columns: the very Pokemon, moves and roles of the card's own tiles.
  await p.waitForTimeout(1500);
  const team = await p.evaluate(() => {
    const card = document.querySelector('[data-squad-card]'), tiles = Array.from(card.querySelectorAll('[data-tiles-of]>.om-tap'));
    const cols = Array.from(card.querySelectorAll('[data-team-look] .col'));
    return { cols: cols.map(n => n.children[1].textContent), tiles: tiles.map(n => n.innerText), moves: cols.map(n => n.querySelectorAll('.mv').length), hidden: tiles.length > 0 && tiles[0].offsetHeight === 0 };
  });
  ok('the team is three columns with the names on its tiles', team.cols.length === 3 && team.cols.every((n, i) => team.tiles[i].includes(n)), team);
  ok('each column lists its moves, and the long tiles are folded', team.moves.every(n => n >= 2) && team.hidden, team);
  await p.locator('[data-team-look] .more').click();
  ok('Details brings the tiles back', await p.locator('[data-tiles-of]>.om-tap').first().isVisible(), null);
  await p.locator('[data-team-look] .col').first().click(); await p.waitForTimeout(1500);
  ok('a tap on a column opens that Pokemon', await h.evaluate((c, n) => !!c.state.detailPoke && c.effectiveRosterForMatch().find(q => q.idx === c.state.detailPoke.idx).name === n.split(' (')[0], team.cols[0]), team.cols[0]);
  await p.keyboard.press('Escape'); await p.waitForTimeout(800);
  await tab('Today');
  ok('other pages do not carry these headlines', await p.evaluate(() => document.querySelectorAll('[role=main] [data-look]').length === 0), null);
  ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await s.ctx.close();

  const web = await open(undefined);
  await web.tab('Box');
  ok('the website is unchanged', await web.p.evaluate(() => !document.querySelector('[data-look]') && !window.ScoutLook), null);
  await web.s.ctx.close(); await close();
  console.log(bad ? bad + ' FAILED' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
