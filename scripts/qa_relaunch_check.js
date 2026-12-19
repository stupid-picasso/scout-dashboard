#!/usr/bin/env node
// launch() in the QA library caches the browser. After a crash (WebKit "Target crashed") the cached browser is dead and every
// later session failed with it; launch() must start a fresh one when the cached one is no longer connected.
const { launch, close } = require('./qa/qa_lib.js');
(async () => {
  const b1 = await launch();
  const same = await launch();
  let bad = 0;
  const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) bad++; };
  check('a live browser is reused', same === b1);
  await b1.close();                                   // stand-in for a crashed browser
  const b2 = await launch();
  check('a closed browser is replaced by a fresh one', b2 !== b1 && b2.isConnected());
  const page = await b2.newPage(); await page.setContent('<p>ok</p>');
  check('the fresh browser can open a page', (await page.textContent('p')) === 'ok');
  await close();
  console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
