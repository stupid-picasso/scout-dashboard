#!/usr/bin/env node
// Usage: node scripts/qa/crash_retry.js <results.json> <shard>
// Run after a failed gating step. Exit 1 (stay red) unless every failure in the results is a browser crash (WebKit's
// "Target crashed / page or browser has been closed"), in which case the whole shard is run once more in a fresh browser.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const [out, shard] = process.argv.slice(2);
const CRASH = /Target (page|crashed)|has been closed|Page crashed|Browser closed/;
let r; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) { console.error('no results to judge: ' + e.message); process.exit(1); }
const fails = r.filter(x => x.status === 'fail');
const crashed = fails.some(x => CRASH.test(x.note));
const lastPass = r.map(x => x.status).lastIndexOf('pass');   // a hang that ends in a crash (a 30 s timeout, then "Target crashed") has no passing test after it
const real = fails.filter(x => !CRASH.test(x.note) && (!crashed || r.indexOf(x) < lastPass));
if (!fails.length || real.length || process.env.DRY) { console.log((real.length ? 'real failures, no retry: ' + real.map(x => x.id).join(' ') : fails.length ? 'DRY: would retry ' + shard + ' after crash in ' + fails.map(x => x.id).join(' ') : 'nothing failed')); process.exit(real.length || !fails.length ? 1 : 0); }
console.log('::warning::browser crash in shard ' + shard + ' (' + fails.map(x => x.id).join(', ') + '): running the shard once more');
const res = spawnSync(process.execPath, [path.join(__dirname, 'qa_run.js'), shard], { stdio: 'inherit', env: { ...process.env, QA_OUT: out.replace(/\.json$/, '-retry.json') } });
process.exit(res.status === null ? 1 : res.status);
