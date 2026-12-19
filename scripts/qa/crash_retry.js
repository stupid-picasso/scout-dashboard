#!/usr/bin/env node
// Usage: node scripts/qa/crash_retry.js <results.json> <shard>
// Run after a failed gating step. Exit 1 (stay red) unless every failure in the results is a browser crash (WebKit's
// "Target crashed / page or browser has been closed", or the hang that leads into one), in which case the whole shard is run once more in a fresh browser.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const [out, shard] = process.argv.slice(2);
const CRASH = /Target (page|crashed)|has been closed|Page crashed|Browser closed/;
let r; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) { console.error('no results to judge: ' + e.message); process.exit(1); }
const fails = r.filter(x => x.status === 'fail');
const HANG = /Timeout \d+ms exceeded/;
const firstCrash = r.findIndex(x => x.status === 'fail' && CRASH.test(x.note));
// A hang that ends in a crash (a 30 s click timeout, then every later test "Target crashed") is the crash starting: the failures
// directly before the first crash, with no passing test between, count as crash precursors. A suite that aborted on a hang while
// opening a fresh session (id SUITE-x) is the same browser stall. Anything else that failed is a real failure: no retry.
const precursor = new Set();
for (let i = firstCrash - 1; firstCrash > 0 && i >= 0 && r[i].status === 'fail' && HANG.test(r[i].note); i--) precursor.add(r[i]);
const stall = x => /^SUITE-/.test(x.id) && HANG.test(x.note);
const real = fails.filter(x => !CRASH.test(x.note) && !precursor.has(x) && !stall(x));
if (!fails.length || real.length || process.env.DRY) { console.log((real.length ? 'real failures, no retry: ' + real.map(x => x.id).join(' ') : fails.length ? 'DRY: would retry ' + shard + ' after crash in ' + fails.map(x => x.id).join(' ') : 'nothing failed')); process.exit(real.length || !fails.length ? 1 : 0); }
console.log('::warning::browser crash in shard ' + shard + ' (' + fails.map(x => x.id).join(', ') + '): running the shard once more');
const res = spawnSync(process.execPath, [path.join(__dirname, 'qa_run.js'), shard], { stdio: 'inherit', env: { ...process.env, QA_OUT: out.replace(/\.json$/, '-retry.json') } });
process.exit(res.status === null ? 1 : res.status);
