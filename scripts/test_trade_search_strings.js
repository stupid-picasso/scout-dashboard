#!/usr/bin/env node
/**
 * test_trade_search_strings.js - search strings for the ticked rows in Tags > Suggest trades.
 *   S1 nothing ticked: no block   S2 the strings, run through a model of the game search (name & CP & stars), select exactly the ticked rows
 *   (plus any already marked for trade) and the stated count matches   S3 a row a search would also catch is listed by hand   S4 cap of 60
 *   S5 no setState in the compute, a stubbed context without the helper still works   S6 in the real page: tick all shown -> strings, copy buttons, tag name
 * USAGE: node scripts/test_trade_search_strings.js [roster.csv]     SCOUT_SRC=<path> runs the source part on another copy; TSS_SHOT=<file> saves a 390px dark screenshot
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  const body = SRC.slice(open + 1, j);
  return { body, fn: new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), body) };
}
const names = ['sv', 'tsv', 'tradeSugStrings', 'tradeSugStrVals', 'isolationStrings', 'tagNameOf'];
const M = {}; names.forEach(n => { M[n] = method(n === 'sv' ? 'tradeSugVals' : n === 'tsv' ? 'tradeSugStrVals' : n); });
t.ok('S0 tradeSugStrings and tradeSugStrVals exist', !!M.tradeSugStrings && !!M.tradeSugStrVals);
if (!M.tradeSugStrings || !M.tradeSugStrVals) t.exit();
t.ok('S5 the compute never calls setState', !/setState\s*\(/.test(M.tradeSugStrings.body) && !/setState\s*\(/.test(M.tradeSugStrVals.body));

const NAMES = ['altaria', 'azumarill', 'melmetal', 'quagsire', 'aron', 'pawniard', 'dragonite', 'mewtwo'];
const roster = [];
for (let i = 0; i < 80; i++) roster.push({ idx: 'r' + String(i).padStart(3, '0'), name: NAMES[i % NAMES.length], cp: 500 + i * 7, stars: i % 4 });
roster.push({ idx: 'dup1', name: 'altaria', cp: 507, stars: 0 }); // same name/CP/stars as r001? no: r000 is altaria 500; make a clash below
roster.find(p => p.idx === 'dup1').cp = 500; // identical to r000 on every searchable field
function mk(extra) {
  const ctx = { state: { copiedKey: '', tagNames: {} }, calls: [],
    effectiveRosterForMatch: () => roster, starsOf: p => p.stars, memoDeps: () => [1], sameDeps: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    copyText(txt, k) { this.calls.push([txt, k]); }, setState() { throw new Error('setState during compute'); }, ...(extra || {}) };
  ['tradeSugStrings', 'tradeSugStrVals', 'isolationStrings', 'tagNameOf'].forEach(n => { ctx[n] = M[n].fn.bind(ctx); });
  return ctx;
}
// The game search: name list & cp list & star list, each term an OR.
function search(text, rows) {
  const parts = text.split('&').map(s => s.trim().split(',').map(x => x.trim()));
  const nm = new Set(parts[0]), cps = new Set(parts[1].map(x => Number(x.replace('cp', '')))), st = parts[2] ? new Set(parts[2].map(x => Number(x.replace('*', '')))) : null;
  return rows.filter(r => nm.has(r.name) && cps.has(r.cp) && (!st || st.has(r.stars)));
}
const w = ids => ({ rows: ids.map(i => ({ idx: i })) });
{ const c = mk();
  t.eq('S1 nothing ticked: no block', c.tradeSugStrVals(w(['r001']), new Set()).tsStrOn, false);
  const ids = ['r001', 'r002', 'r003', 'r004', 'r005', 'r006', 'r007', 'r010', 'r011', 'r012'], on = new Set(ids);
  const v = c.tradeSugStrVals(w(ids), on);
  t.ok('S2 block shows with a ticked row', v.tsStrOn && v.tsStrBatches.length > 0, v);
  t.eq('S2 title carries the ticked count', v.tsStrTitle, 'Search strings for the 10 ticked');
  const hit = new Set(); let allOk = true, countsOk = true;
  v.tsStrBatches.forEach(b => { const rows = search(b.text, roster); rows.forEach(r => hit.add(r.idx)); countsOk = countsOk && b.expect === 'The game should show ' + rows.length + ' Pokemon.'; allOk = allOk && rows.every(r => on.has(r.idx)); });
  t.ok('S2 every string selects only ticked rows', allOk);
  t.ok('S2 the stated count equals what the search model selects', countsOk);
  t.eq('S2 together they select exactly the ticked rows', [...hit].sort(), ids.slice().sort());
  t.eq('S2 tag name is the app default', v.tsStrTagName, 'Trade');
  v.tsStrBatches[0].onCopy(); v.tsStrNameCopy();
  t.eq('S2 copy buttons copy the string and the tag name', c.calls.map(x => x[0]), [v.tsStrBatches[0].text, 'Trade']);
  t.eq('S2 no hand leftovers here', v.tsStrManual, '');
  // already marked for trade may also be caught
  const c2 = mk(); const R = c2.effectiveRosterForMatch(); R.find(p => p.idx === 'dup1').forTrade = true;
  const v2 = c2.tradeSugStrVals(w(['r000']), new Set(['r000']));
  t.ok('S3 an identical copy already marked for trade does not force a by-hand line', v2.tsStrBatches.length === 1 && v2.tsStrManual === '', v2);
  R.find(p => p.idx === 'dup1').forTrade = false;
  const c3 = mk(); const v3 = c3.tradeSugStrVals(w(['r000']), new Set(['r000']));
  t.eq('S3 an identical unmarked copy: no string, listed by hand', [v3.tsStrBatches.length, /^By hand \(a search would catch others\): altaria 500 CP$/.test(v3.tsStrManual)], [0, true]);
}
{ const big = roster.slice(0, 80).map(p => p.idx), c = mk(), v = c.tradeSugStrVals(w(big), new Set(big));
  t.ok('S4 capped at 60 and says so', /^Strings cover the first 60 of 80 ticked\./.test(v.tsStrCap), v.tsStrCap);
  const n = v.tsStrBatches.reduce((a, b) => a + Number(/show (\d+)/.exec(b.expect)[1]), 0);
  t.ok('S4 the strings select no more than 60 rows', n <= 60, n); }
{ const c = mk({ tradeSugStrings: undefined }); delete c.tradeSugStrings;
  t.eq('S5 a context without the helper gives no block (fallback)', c.tradeSugStrVals(w(['r001']), new Set(['r001'])).tsStrOn, false);
  const sv = M.sv; t.ok('S5 tradeSugVals guards the strings with the helper check', !!sv && /tradeSugStrVals/.test(sv.body)); }

// S6: the real page
(async () => {
  let session, close;
  try { ({ session, close } = require('./qa/qa_lib')); } catch (e) { t.ok('S6 qa_lib loads', false, String(e)); t.exit(); }
  function fixtureWithExtras() {
    const lines = fs.readFileSync(path.join(__dirname, 'fixtures', 'qa_roster.csv'), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
    const base = lines[2].split(',');
    const extra = [0, 1, 2, 3, 4].map(i => { const c = base.slice(); c[0] = String(900 + i); c[1] = 'Mewtwo'; c[3] = '150'; c[5] = String(2400 - i * 20); c[7] = String(1 + i); c[8] = '11'; c[9] = '13'; c[10] = String((1 + i + 24) / 45 * 100); return c.join(','); });
    const out = path.join(os.tmpdir(), 'scout-trade-strings-' + process.pid + '.csv');
    fs.writeFileSync(out, lines.concat(extra).join('\n') + '\n');
    return out;
  }
  const CSV = process.argv[2] || fixtureWithExtras();
  const s = await session({ url: 'file://' + path.join(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: false, width: 390, height: 844, feed: false });
  const page = s.page;
  await s.load(CSV);
  await s.go('TOOLS');
  await s.set({ toolsMode: 'tags' });
  await page.waitForSelector('[data-trade-suggest]');
  await page.getByRole('button', { name: 'Suggest trades' }).click();
  await page.waitForSelector('[data-trade-suggest] input[type=checkbox]');
  const worth = await s.logic(l => l.tradeWorthCurrent().worth);
  if (worth > 0) {
    t.eq('S6 no strings block before anything is ticked', await page.locator('[data-trade-strings]').count(), 0);
    await page.getByRole('button', { name: 'Tick all shown' }).click();
    await page.waitForSelector('[data-trade-strings]');
    const r = await s.logic(l => { const on = (l.state.tradeSugOn || []).map(String); const roster = l.effectiveRosterForMatch(); const v = l.tradeSugVals();
      return { n: on.length, batches: v.tsStrBatches.length, title: v.tsStrTitle, dom: document.querySelectorAll('[data-trade-strings] .su89').length, texts: v.tsStrBatches.map(b => b.text), manual: v.tsStrManual, cap: v.tsStrCap }; });
    t.ok('S6 one copy button per batch', r.batches > 0 && r.dom === r.batches, r);
    t.ok('S6 the title counts the ticked rows', r.title === 'Search strings for the ' + r.n + ' ticked', r.title);
    t.eq('S6 the Copy name button is there', await page.locator('[data-trade-strings]').getByRole('button', { name: 'Copy name' }).count(), 1);
    t.ok('S6 the hint line is there', (await page.getByText(/Paste a string in the game search, check the count, select all, add the tag, then tap Mark here/).count()) === 1);
    if (process.env.TSS_SHOT) { await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await s.settled(); await page.locator('[data-trade-strings]').scrollIntoViewIfNeeded(); await page.locator('[data-trade-suggest]').screenshot({ path: process.env.TSS_SHOT }); }
    if (process.env.TSS_REPORT) console.log('REPORT', JSON.stringify({ ticked: r.n, batches: r.batches, lengths: r.texts.map(x => x.length), first: r.texts[0], manual: r.manual, cap: r.cap }));
    await page.getByRole('button', { name: 'Clear' }).click();
    await s.settled();
    t.eq('S6 clearing the ticks hides the block', await page.locator('[data-trade-strings]').count(), 0);
  }
  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
