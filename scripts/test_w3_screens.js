#!/usr/bin/env node
/**
 * test_w3_screens.js - the screen redesign, on the real page (Chromium, dark theme).
 *   A  bugs: chips readable in dark, a measured Pokemon never says "IVs are missing", trade is blue and build is amber,
 *      no "null CP", no "0 Pokemon" heading, Today's transfer row shows the Sort queue's count
 *   B-C Settings, detail, Raids, Search, Today and PvP layout
 *   D  44px targets, type sizes, neutral selected chips, Diagnostics last
 * USAGE: node scripts/test_w3_screens.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

// WCAG contrast of every element matched, against the first opaque background behind it.
const CONTRAST = sel => {
  const rgb = c => { const x = document.createElement('canvas').getContext('2d'); x.clearRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return x.getImageData(0, 0, 1, 1).data; };
  const lum = d => [0, 1, 2].map(i => { const v = d[i] / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  return [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().width > 0).map(e => {
    let n = e, bg = null; while (n && !bg) { const d = rgb(getComputedStyle(n).backgroundColor); if (d[3] > 200) bg = d; n = n.parentElement; }
    const a = lum(rgb(getComputedStyle(e).color)), b = lum(bg || [12, 27, 31, 255]);
    return { text: (e.innerText || '').trim().slice(0, 20), ratio: Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 10) / 10 };
  });
};

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false, sentenceCase: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w3-'));
  const base = fs.readFileSync(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'), 'utf8').trimEnd().split('\n');
  const cols = base[0].split(',').length;
  const row = s2 => { const a = s2.split(','); while (a.length < cols) a.push(''); return a.join(','); };
  const csv = path.join(dir, 'r.csv');
  fs.writeFileSync(csv, base.concat([
    row('9001,Hydreigon,,635,M,3827,180,14,15,13,93.3,42,42,Bite,Brutal Swing,Dragon Pulse'),
    row('9002,Pawniard,,624,M,,60,1,2,3,13.3,10,10,Scratch,Night Slash,')
  ]).join('\n') + '\n');
  await s.load(csv); await s.recalc();
  const wait = (ms = 500) => s.page.waitForTimeout(ms);
  const set = async o => { await s.set(o); await wait(); };
  const main = () => s.page.evaluate(() => document.querySelector('.app-root').innerText);

  // ---- A: bugs ----
  await set({ tab: 'tools', toolsMode: 'search' });
  const presets = (await s.page.evaluate(CONTRAST, '.app-root button[aria-pressed]')).filter(x => x.text);
  t.ok('A1 every search chip reads at 4.5:1 or better in dark', presets.length > 10 && presets.every(x => x.ratio >= 4.5), presets.filter(x => x.ratio < 4.5).slice(0, 5));

  const why = await s.logic(l => { const p = l.effectiveRosterForMatch().find(x => x.name === 'Hydreigon' && x.cp === 3827); return p ? l.verdictWhyFor(p) : null; });
  const ivLine = why && why.find(x => x.label === 'IV RANK').text, spLine = why && why.find(x => x.label === 'PVP SPECIES').text;
  t.ok('A2 a measured Pokemon over 2500 CP gets its Master rank, not "IVs are missing"', /master/i.test(ivLine || '') && !/missing/i.test(ivLine), ivLine);
  t.ok('A2 its PvP species line says why there is no league', !/No league data/.test(spLine || 'No league data'), spLine);

  const col = await s.page.evaluate(() => { const el = document.createElement('span'); document.body.appendChild(el); const g = v => { el.style.color = 'var(' + v + ')'; return getComputedStyle(el).color; }; const r = { trade: g('--v-trade'), build: g('--v-build'), info: g('--info'), amber: g('--amber-text') }; el.remove(); return r; });
  t.eq('A3 trade is blue and build is amber', [col.trade, col.build], [col.info, col.amber]);

  const pawn = await s.logic(l => { const p = l.effectiveRosterForMatch().find(x => x.name === 'Pawniard' && !x.cp); return p ? String(p.idx) : ''; });
  await set({ tab: 'recommend', transferQueue: [pawn] });
  const queue = await main();
  t.ok('A4 a Pokemon with no CP reads "CP unknown", never "null CP"', /CP unknown/.test(queue) && !/null CP|undefined CP/.test(queue), queue.match(/.{0,30}(null|undefined) CP.{0,10}/));

  await set({ tab: 'tools', toolsMode: 'bulk' });
  const bulk = await main();
  t.ok('A5 Transfer strings never opens with a "0 Pokemon" line', !/(^|\n)0 (Pokemon|to let go)/.test(bulk), bulk.slice(0, 200));

  await set({ tab: 'recommend', transferQueue: [pawn] });
  const look = +((await main()).match(/(\d+) to look at/) || [0, 0])[1];
  await set({ tab: 'today' });
  const today = await main();
  const shown = +((today.match(/(\d+)\s*\n?\s*Transfer to look at/) || [0, -1])[1]);
  t.ok('A6 Today shows the same transfer count as Sort, and no zero row', look > 0 && shown === look && !/Queued for transfer/.test(today), { look, shown });

  // ---- B: Settings, detail, Raids, Search ----
  await set({ tab: 'home' });
  const home = await main();
  t.ok('B1 Settings has no unrelated stat tiles and leads with Planning', !/great league projects/i.test(home) && home.indexOf('Planning') >= 0 && home.indexOf('Planning') < home.indexOf('Refresh everything'), home.slice(0, 200));

  await s.logic(l => l.openDetail(l.effectiveRosterForMatch().find(x => x.name === 'Hydreigon' && x.cp === 3827))); await wait(1200);
  const det = await s.page.evaluate(() => { const d = document.querySelector('[role=dialog][aria-label="Pokemon details"]'); return d.innerText; });
  t.eq('B2 the detail sheet shows the CP once above the fold', (det.slice(0, det.search(/Candy/i)).replace(/\n/g, ' ').match(/3827/g) || []).length, 1);
  t.ok('B2 no empty stardust cell and no filler recommendation', !/—\s*\n\s*stardust/i.test(det) && !/No urgent action/.test(det), det.slice(0, 400));
  t.ok('B2 moves come before the Max Battle block', det.search(/\nmoves/i) >= 0 && det.search(/\nmoves/i) < det.search(/max battles/i), [det.search(/\nmoves/i), det.search(/max battles/i)]);
  await s.logic(l => l.closeDetail()); await wait();

  await set({ tab: 'raid' });
  t.eq('B3 the Raids heading is not boxed in a card', await s.page.evaluate(() => getComputedStyle([...document.querySelectorAll('[role=main] div')].find(d => d.childElementCount === 0 && /^raid counters$/i.test(d.textContent.trim())).parentElement).backgroundColor), 'rgba(0, 0, 0, 0)');

  await set({ tab: 'tools', toolsMode: 'search' });
  t.eq('B4 the tool switcher is the segment control with a pressed state', await s.page.evaluate(() => [...document.querySelectorAll('.seg2 button[aria-pressed=true]')].map(b => b.textContent.trim())), ['Search']);

  // ---- C: Today and Battle ----
  await set({ tab: 'today' });
  const acts = await s.page.evaluate(() => [...document.querySelectorAll('[data-do-now] [role=button]')].map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  t.ok('C1 Today has four actions, no zero rows and no app upkeep', acts.length === 4 && !acts.some(a => /^0 |Moves to verify|dex entries/i.test(a)), acts);
  await set({ tab: 'pvp' });
  const lg = await s.page.evaluate(() => { const r = document.querySelector('.sub-sticky'); return { over: r.scrollWidth - r.clientWidth, h: [...r.children].map(c => Math.round(c.getBoundingClientRect().height)), right: Math.max(...[...r.children].map(c => c.getBoundingClientRect().right)) }; });
  t.ok('C2 every PvP league chip is on screen and 44px tall', lg.right <= 390 && lg.over <= 0 && lg.h.length >= 3 && lg.h.every(h => h >= 44), lg);

  // ---- D: global tokens and the remaining screens ----
  await set({ tab: 'roster', rosterSub: 'all' });
  const small = await s.page.evaluate(() => [...document.querySelectorAll('.app-root button, .app-root select, .app-root summary')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; }).map(e => (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20) + ' ' + Math.round(e.getBoundingClientRect().height)));
  t.eq('D1 every button, select and summary on Box is at least 44px tall', small, []);
  const odd = await s.page.evaluate(() => [...new Set([...document.querySelectorAll('.app-root [role=main] *')].filter(e => e.getBoundingClientRect().width > 0 && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => getComputedStyle(e).fontSize))].filter(f => ['12px', '22px'].includes(f)));
  t.eq('D2 Box text uses no 12px or 22px size', odd, []);

  await set({ tab: 'pvp' });
  const sel = await s.page.evaluate(() => { const el = document.createElement('span'); el.style.color = 'var(--ink-900)'; document.body.appendChild(el); const ink = getComputedStyle(el).color; el.remove(); return { ink, chip: getComputedStyle(document.querySelector('.sub-sticky').children[0]).backgroundColor }; });
  t.eq('D3 the selected league chip is neutral, teal is for actions', sel.chip, sel.ink);

  await set({ tab: 'progress' });
  const log = await main();
  t.ok('D4 the Progress log puts Diagnostics last', log.indexOf('Diagnostics') > log.indexOf('Log snapshot') && log.indexOf('Diagnostics') > log.indexOf('Import log'), [log.indexOf('Diagnostics'), log.indexOf('Import log')]);

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
