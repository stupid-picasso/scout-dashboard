#!/usr/bin/env node
// Diagnostic for the webkit flake of IMP-11 (800-row import). Not part of the QA suites. Repeats the same steps as the test in fresh sessions and records
// what the page looks like when the wait for '800 Pokemon loaded' times out. Usage: node scripts/qa/diag_imp11.js <repeats> <out.json>
const fs = require('fs'), os = require('os'), path = require('path');
const { session, REPO, IS_WEBKIT } = require('./qa_lib');
const SMOKE = path.join(REPO, 'scripts', 'fixtures', 'smoke.csv');
const N = parseInt(process.argv[2] || '10', 10), OUT = process.argv[3] || 'diag-imp11.json';
const tmp = '/tmp/qa/tmp_csv_diag'; fs.mkdirSync(tmp, { recursive: true });
const base = fs.readFileSync(SMOKE, 'utf8');
const big = [base.split('\n')[0]]; for (let i = 0; i < 800; i++) big.push(base.split('\n')[1 + (i % 10)].replace(/^\d+/, i));
fs.writeFileSync(tmp + '/big.csv', big.join('\n') + '\n'); fs.writeFileSync(tmp + '/small.csv', base);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
(async () => {
  for (let i = 0; i < N; i++) {
    const mode = process.env.DIAG_ALL_HARNESS ? 'harness-load' : (i % 2 === 0 ? 'harness-load' : 'manual-load');   // the real session.load() vs the same steps with extra observation
    const rec = { i, mode, browser: IS_WEBKIT ? 'webkit' : 'chromium', load1: os.loadavg()[0], cpus: os.cpus().length, t: {}, notes: [] };
    let s;
    try {
      s = await session({ feed: false });
      await s.load(tmp + '/small.csv');   // first import: the roster is empty, so no question. The suite had imported other files into s2 before IMP-11.
      await s.load(tmp + '/small.csv');   // second import: now the 'Replace your roster?' question is part of the path
      await s.page.evaluate(() => { window.__gaps = []; let last = performance.now(); (function tick(now) { if (now - last > 250) window.__gaps.push(Math.round(now - last)); last = now; requestAnimationFrame(tick); })(last); });
      const t0 = Date.now();
      if (mode === 'harness-load') {
        await s.load(tmp + '/big.csv'); rec.t.loadReturned = Date.now() - t0;
      } else {
        await s.logic(l => { window.__qaImported = false; const orig = l.importCsvText; l.importCsvText = function (...a) { l.importCsvText = orig; try { return orig.apply(this, a); } finally { window.__qaImported = true; } }; });
        await s.page.setInputFiles('input[type=file][accept=".csv"]', tmp + '/big.csv'); rec.t.fileSet = Date.now() - t0;
        await s.page.waitForFunction(() => window.__qaImported === true); rec.t.imported = Date.now() - t0;
        const b = s.page.getByText('REPLACE', { exact: true });
        rec.replaceCountAtOnce = await b.count();
        await sleep(600); rec.replaceCountAfter600ms = await b.count();
        if (rec.replaceCountAtOnce === 0 && rec.replaceCountAfter600ms > 0) rec.notes.push('REPLACE button appeared late: load() would have skipped the confirm');
        if (rec.replaceCountAfter600ms) { await b.first().click(); await s.page.waitForFunction(() => { const l = window.__qaFindLogic(); return !!l && !l.state.pendingConfirm; }); }
        rec.t.loadReturned = Date.now() - t0;
      }
      try { await s.page.waitForFunction(() => /800 Pokemon loaded/.test(document.body.innerText), null, { timeout: 20000 }); rec.t.loaded = Date.now() - t0; rec.ok = true; }
      catch (e) {
        rec.ok = false; rec.t.timeout = Date.now() - t0;
        const text = await s.text(); rec.pageText = text.slice(0, 600);
        rec.hasReplaceQuestion = /Replace your roster/i.test(text);
        rec.state = await s.logic(l => ({ pendingConfirm: !!l.state.pendingConfirm, n: (l.state.pokemon || l.state.roster || []).length, tab: l.state.tab }));
        try { await s.page.screenshot({ path: OUT.replace(/\.json$/, '') + '-fail' + i + '.png' }); } catch (_) {}
      }
      rec.rafGaps = await s.page.evaluate(() => window.__gaps || []); rec.errors = s.errors.slice(0, 5); rec.logs = (s.logs || []).slice(-8);
    } catch (e) { rec.ok = false; rec.exception = String(e.message).split('\n')[0]; }
    try { if (s) await s.close(); } catch (_) {}
    results.push(rec);
    console.log(JSON.stringify({ i, mode, ok: rec.ok, loaded: rec.t.loaded, replaceLate: rec.notes.length ? 1 : 0, replaceQuestion: rec.hasReplaceQuestion, maxGap: Math.max(0, ...(rec.rafGaps || [0])), load1: rec.load1.toFixed(2) }));
    fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  }
  const bad = results.filter(r => !r.ok);
  const sum = [`${IS_WEBKIT ? 'webkit' : 'chromium'}: ${results.length} runs, ${bad.length} timeouts`, ...bad.map(r => `- run ${r.i} (${r.mode}): replaceQuestionOnScreen=${r.hasReplaceQuestion} state=${JSON.stringify(r.state)} rafGaps=${JSON.stringify(r.rafGaps)} text="${(r.pageText || r.exception || '').slice(0, 160).replace(/\n/g, ' ')}"`), ...results.filter(r => r.notes.length).map(r => `- run ${r.i}: ${r.notes.join('; ')}`)].join('\n');
  console.log('\n' + sum); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### IMP-11 diagnostic\n```\n' + sum + '\n```\n');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
