#!/usr/bin/env node
// crash_retry.js decides whether a red QA shard is a browser stall (run it once more) or a real failure (stay red).
// Fixtures follow the shapes seen in the soak run: a click timeout that turns into a crash cascade while later
// tests that need no browser keep passing, a suite that hangs opening a fresh session, a real assertion failure.
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-retry-'));
let n = 0, bad = 0;
const t = (id, status, note) => ({ id, status, note: note || '' });
const CRASH = 'page.evaluateHandle: Target crashed';
const verdict = rows => {
  const f = path.join(dir, 'r' + (n++) + '.json'); fs.writeFileSync(f, JSON.stringify(rows));
  const r = spawnSync(process.execPath, [path.join(__dirname, 'qa', 'crash_retry.js'), f, 'x'], { env: { ...process.env, DRY: '1' }, encoding: 'utf8' });
  return r.status === 0 ? 'retry' : 'red';
};
const check = (name, got, want) => { if (got === want) console.log('ok   ' + name); else { bad++; console.log('FAIL ' + name + ': got ' + got + ', want ' + want); } };

check('hang then crash cascade, later browser-free tests pass: retry',
  verdict([t('A', 'pass'), t('KEEPREV-01', 'fail', 'locator.click: Timeout 30000ms exceeded.'), t('B', 'fail', CRASH), t('C', 'fail', CRASH), t('D', 'pass')]), 'retry');
check('assertion failure before the hang and crash: red',
  verdict([t('A', 'fail', 'expected 3 got 4'), t('B', 'pass'), t('H', 'fail', 'locator.click: Timeout 30000ms exceeded.'), t('C', 'fail', CRASH)]), 'red');
check('a pass between the hang and the crash: the hang is real, red',
  verdict([t('H', 'fail', 'locator.click: Timeout 30000ms exceeded.'), t('P', 'pass'), t('C', 'fail', CRASH)]), 'red');
check('suite aborted on a hang opening a fresh session: retry',
  verdict([t('A', 'pass'), t('SUITE-c', 'fail', 'page.waitForFunction: Timeout 30000ms exceeded.')]), 'retry');
check('suite aborted on a closed page: retry',
  verdict([t('A', 'pass'), t('SUITE-e', 'fail', 'page.evaluate: Target page, context or browser has been closed')]), 'retry');
check('lone hang with no crash: red', verdict([t('H', 'fail', 'locator.click: Timeout 30000ms exceeded.'), t('A', 'pass')]), 'red');
check('lone assertion failure: red', verdict([t('A', 'fail', 'expected true')]), 'red');
check('nothing failed: red exit (nothing to retry)', verdict([t('A', 'pass')]), 'red');

fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
