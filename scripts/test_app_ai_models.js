#!/usr/bin/env node
/**
 * test_app_ai_models.js - iPhone app: AI calls start with Google's "latest" alias, then full Flash, then Lite, with no model
 * names to maintain; a lookup that leaves something missing names it and says why. Needs playwright (PW_CHROMIUM).
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
  await page.addInitScript(() => {
    window.__noFirstRun = true;
    const status = window.__status = { available: true, state: 'idle', mode: 'details', read: { reads: [] } };
    const ok = () => Promise.resolve();
    window.__kept = null;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
      start: ok, stop: ok, status: () => Promise.resolve(status), showWindow: ok, copyReads: ok, copyLog: ok, clearLog: ok, setFlag: ok,
      crop: () => Promise.resolve({ data: '/9j/2wBDAAEBAQE=' }), clearReads: a => { window.__kept = a.keep; return ok(); } } } };
  });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.ScoutApp && window.ScoutLive && window.ScoutApp.mechanics, null, { timeout: 30000 });
  const wait = () => page.waitForTimeout(500);
  const run = (fn, arg) => page.evaluate(fn, arg);
  await page.waitForFunction(() => window.ScoutApp._advice, null, { timeout: 30000 });
  const got = await run(async () => {
    const c = window.ScoutApp;
    c.fetchWithDeadline = async url => ({ ok: true, status: 200, json: async () => ({ models: ['gemini-4.0-flash-lite', 'gemini-3.8-flash', 'gemini-4.0-flash'].map(n => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) }) });
    const asked = [], out = {};
    c.geminiTryModel = async (key, model) => { asked.push(model); return { kind: 'ok', text: 'x' }; };
    const call = () => c.callGeminiWithKey({ messages: [{ role: 'user', content: 'hi' }] }, 'k1');
    await call(); await call();
    out.asked = asked.slice();
    out.list = await c.geminiRotation('k1', false);
    out.picture = await c.geminiRotation('k1', true);
    out.think = c.thinkingLadder('gemini-flash-latest', false);
    out.ms = c.GEMINI.TEXT_MS;
    const plain = c.geminiTryModel, tried = [];
    c.geminiTryModel = async (key, model) => { tried.push(model); return model === 'gemini-flash-latest' ? { kind: 'hung', deadlineMs: 75000 } : { kind: 'ok', text: 'ok' }; };
    const answer = await c.callGeminiWithKey({ messages: [{ role: 'user', content: 'hi' }] }, 'k1');
    out.hung = tried.concat(answer);
    c.geminiTryModel = plain;
    c.geminiForget('k1', 'gemini-flash-latest');
    out.after = await c.geminiRotation('k1', false);
    c.missingMoveNames = () => ['wrap red', 'aura wheel'];
    await new Promise(r => c.setState({ moveFetchError: '' }, r));
    out.noAnswer = c.aiWhy('moves');
    await new Promise(r => c.setState({ moveFetchError: 'Gemini daily quota exhausted for this key (429).' }, r));
    out.limit = c.aiWhy('moves');
    return out;
  });
  t.eq('both calls go to the latest alias', got.asked, ['gemini-flash-latest', 'gemini-flash-latest']);
  t.eq('text: a Lite model is the second try, then full Flash newest first', got.list, ['gemini-flash-latest', 'gemini-4.0-flash-lite', 'gemini-4.0-flash', 'gemini-3.8-flash']);
t.eq('pictures keep full Flash first', got.picture, ['gemini-flash-latest', 'gemini-4.0-flash', 'gemini-3.8-flash', 'gemini-4.0-flash-lite']);
t.eq('text asks for low thinking, with a plain second try', got.think, [{ thinkingLevel: 'low' }, null]);
t.eq('text has 75 seconds', got.ms, 75000);
t.eq('the best one hangs: a Lite model answers', got.hung, ['gemini-flash-latest', 'gemini-4.0-flash-lite', 'ok']);
  t.eq('an alias Google no longer serves is left out', got.after[0], 'gemini-4.0-flash-lite');
  t.eq('names what is missing, no limit claimed', got.noAnswer, ': wrap red, aura wheel (the AI gave no usable answer)');
  t.ok('a limit is named when Google said so', /limit is used up/.test(got.limit), got.limit);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close(); t.exit();
})().catch(e => { console.error(e); process.exit(1); });
