#!/usr/bin/env node
/**
 * test_w2_bugs_page.js - the real page (Chromium) for the W2 bug batch:
 *   B1 the three "I ..." batch buttons read in the dark theme and are 40px tall   B2 the confirm dialog sits above the toast
 *   B3 a loaded sprite hides the fallback initial behind it                      B4 no empty Evolution chain card
 *   B5 a Recs row with no league has no leading dots                             B6 the READY NOW title states the CP range the list holds
 *   B7 typing a raid boss name fills its types                                   B8 a PvP IV rank is not labelled as an IV
 *   B9 a removed saved team can be undone and an identical squad is not saved twice
 *   B10 power-up advice says when the CP it reaches is under the league floor     B11 no double period in the cup line
 *   B12 a league with no squad says why
 * USAGE: node scripts/test_w2_bugs_page.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();
(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2-'));
  const base = fs.readFileSync(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'), 'utf8').trimEnd().split('\n');
  const cols = base[0].split(',').length;
  const dialga = '9000,Dialga,,483,,4286,200,15,15,15,100,50,50,Dragon Breath,Draco Meteor,Iron Head'.split(',');
  while (dialga.length < cols) dialga.push('');
  const csv = path.join(dir, 'r.csv');
  fs.writeFileSync(csv, base.concat(dialga.join(',')).join('\n') + '\n');
  await s.load(csv);
  const vals = fn => s.logic((l, src) => (new Function('v', 'l', 'return (' + src + ')(v, l)'))(l.renderVals(), l), String(fn));
  const wait = () => s.page.waitForTimeout(400);

  // B1 (dark is the session's colour scheme)
  // The buttons only render after copying a batch, so their own style strings are read from the source and applied in the page.
  const src = fs.readFileSync(path.resolve(REPO, process.env.SCOUT_SRC || 'Scout Dashboard.dc.html'), 'utf8');
  const styles = ['tg.onDone', 'b.onDone', 'kb.onDone'].map(name => ({ name, style: (src.match(new RegExp('onClick="\\{\\{ ' + name.replace('.', '\\.') + ' \\}\\}"[^>]*style="([^"]*)"')) || [])[1] }));
  const btns = await s.page.evaluate(list => {
    const lum = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [0, 1, 2].map(i => { const v = d[i] / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
    return list.map(({ name, style }) => {
      if (!style) return { name, found: false };
      const el = document.createElement('button'); el.setAttribute('style', style); el.textContent = 'I tagged these'; document.body.appendChild(el);
      const cs = getComputedStyle(el), a = lum(cs.color), b = lum(cs.backgroundColor), h = el.getBoundingClientRect().height; el.remove();
      return { name, found: true, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), h };
    });
  }, styles);
  t.ok('B1 the three buttons are found', btns.every(b => b.found), btns);
  t.ok('B1 each reads at 4.5:1 or better in dark', btns.every(b => b.ratio >= 4.5), btns);
  t.ok('B1 each is 40px tall', btns.every(b => b.h >= 40 && b.h <= 40.5), btns);

  // B2
  await s.set({ csvNotice: 'Imported', pendingConfirm: { title: 'Replace your roster?', message: 'x', actions: [] } }); await wait();
  const z = await s.page.evaluate(() => ({ dlg: +getComputedStyle(document.querySelector('[role=alertdialog][aria-label=Confirm]').parentElement).zIndex, toast: +getComputedStyle(document.querySelector('.ios-toast')).zIndex }));
  t.ok('B2 the dialog is above the toast', z.dlg > z.toast, z);
  await s.set({ csvNotice: '', pendingConfirm: null });

  // B3
  const vis = await s.logic(l => {
    const box = document.createElement('span'), f = document.createElement('span'), img = document.createElement('img');
    f.className = 'su17'; box.append(f, img); document.body.appendChild(box);
    l.makeSpriteRefByDex(184, null)(img);
    const out = []; img.onload && img.onload(); out.push(f.style.visibility); img.onerror(); out.push(f.style.visibility); box.remove(); return out;
  });
  t.eq('B3 the initial hides on load and returns on error', vis, ['hidden', '']);

  // B4
  const chains = await s.logic(l => [l.evolutionChainFor({ name: 'Skarmory' }), (l.evolutionChainFor({ name: 'Azumarill' }) || []).length]);
  t.ok('B4 no chain is null, a real chain stays', chains[0] === null && chains[1] > 1, chains);

  // B5
  await s.set({ tab: 'recommend' }); await wait();
  const recs = await s.page.evaluate(() => document.body.innerText);
  t.ok('B5 the Dialga row is listed', /4286 CP/.test(recs), recs.slice(0, 300));
  t.ok('B5 no line starts with a dot', !/(^|\n)\s*·/.test(recs), (recs.match(/(^|\n)\s*·.*/) || [''])[0]);

  // B6, B8, B12
  await s.set({ tab: 'pvp', league: 'great', pvpView: 'teams' }); await wait();
  const great = await vals(v => ({ title: v.pvpReadyTitle, line: v.pvpTeam ? v.pvpTeam.members[0].line : '' }));
  t.eq('B6 the title names the real range', great.title, 'READY NOW \u00b7 1225\u20131500 CP');
  t.ok('B8 the squad line says rank, not IV', /% rank/.test(great.line) && !/% IV/.test(great.line), great);
  const roster = await s.logic(l => l.state.roster);
  await s.set({ roster: roster.slice(0, 1), league: 'master' }); await wait();
  const none = await s.page.evaluate(() => { const e = document.querySelector('[data-no-squad]'); return e ? e.innerText : ''; });
  t.ok('B12 a league with no squad says why', /No squad yet: it needs three/.test(none), none);
  await s.set({ roster, league: 'great' });

  // B7
  await s.set({ typeTable: {}, raidBossTypes: [] });
  await s.logic(l => l.setRaidBossName('Machamp')); await wait();
  t.eq('B7 the built-in types fill in', (await s.state()).raidBossTypes, ['Fighting']);

  // B9
  const teams = await s.logic(async l => {
    const wait = () => new Promise(r => setTimeout(r, 100));
    const raw = { league: 'great', members: [{ p: { name: 'Azumarill', idx: 1, cp: 1498 } }, { p: { name: 'Machamp', idx: 3, cp: 1486 } }] };
    l.setState({ savedTeams: [] }); await wait();
    l.saveTeam(raw); await wait(); l.saveTeam({ ...raw, members: raw.members.slice().reverse() }); await wait();
    const saved = l.state.savedTeams.length;
    l.removeTeam(l.state.savedTeams[0].id); await wait();
    const after = l.state.savedTeams.length, label = l.state.undoLabel;
    l.performUndo(); await wait();
    return { saved, after, label, back: l.state.savedTeams.length };
  });
  t.ok('B9 an identical squad is saved once', teams.saved === 1, teams);
  t.ok('B9 removing offers undo and undo restores it', teams.after === 0 && /^Removed /.test(teams.label) && teams.back === 1, teams);

  // B10
  const gap = await s.logic(l => {
    const keep = [l.powerUpPlanFor, l.powerUpCostFor, l.inBand];
    l.powerUpPlanFor = () => ({ sameForm: true, form: 'Talonflame', target: 50, cpAt: 2297 }); l.powerUpCostFor = () => null; l.inBand = () => false;
    const out = l.metaGapsFor({ p: { name: 'Talonflame', cp: 2000 }, a: { movesOk: true, rank: 99 } }, 'ultra', null, null);
    [l.powerUpPlanFor, l.powerUpCostFor, l.inBand] = keep; return out[0].text;
  });
  t.ok('B10 advice under the floor says so', /2297 CP/.test(gap) && /under the 2300 CP floor/.test(gap), gap);

  // B11
  const day = 86400000, iso = ms => new Date(ms).toISOString();
  await s.set({ tab: 'pvp', league: 'season', feed: { source: 'test', fetchedAt: iso(Date.now()), events: [], gbl: [{ start: iso(Date.now() - day), end: iso(Date.now() + 6 * day), season: 'S', leagues: [{ name: 'Great League: Mega Edition', cp: 1500, mega: true, cup: { types: ['water'] }, rules: ['Mega Evolutions are eligible.'] }] }] } });
  await wait();
  const line = await vals(v => v.seasonLine);
  t.ok('B11 the cup line has no double period', /Mega Evolutions are eligible\./.test(line) && !/\.\./.test(line), line);

  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
