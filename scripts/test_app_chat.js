#!/usr/bin/env node
/**
 * test_app_chat.js - iPhone app: the Professor chat thinks freely, shows the answer as it arrives, draws headings and lists,
 * links owned Pokemon to their page and links the web only from Google Search results. Fake Gemini; needs playwright.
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
    const c = window.ScoutApp, out = { sent: [] };
    const put = s => new Promise(r => c.setState(s, r));
    c.effectiveRosterForMatch = (list => () => list)([{ name: 'Clefable', cp: 900 }, { name: 'Clefable', cp: 1493 }]);
    let opened = null;
    c.openDetail = p => { opened = p.cp; };
    c.fetchWithDeadline = async () => ({ ok: true, status: 200, json: async () => ({ models: [{ name: 'models/gemini-4.0-flash-lite', supportedGenerationMethods: ['generateContent'] }] }) });
    const enc = new TextEncoder(), event = o => enc.encode('data: ' + JSON.stringify({ candidates: [o] }) + '\n\n');
    let release;
    const gate = new Promise(r => { release = r; });
    const real = window.fetch;
    window.fetch = async (url, o) => {
      if (String(url).indexOf(':streamGenerateContent') < 0) return real(url, o);
      out.sent.push(JSON.parse(o.body));
      return new Response(new ReadableStream({ async start(s) {
        s.enqueue(event({ content: { parts: [{ text: 'secret thought', thought: true }, { text: '### Team\n- **Clefable** leads, see [here](https://made.up/x)\n' }] } }));
        await gate;
        s.enqueue(event({ content: { parts: [{ text: 'Good luck <img src=x onerror=alert(1)>' }] }, finishReason: 'STOP', groundingMetadata: { groundingChunks: [{ web: { uri: 'https://pvpoke.com/a(b)', title: 'PvPoke' } }, { web: { uri: 'javascript:alert(1)', title: 'bad' } }] } }));
        s.close();
      } }), { status: 200 });
    };
    await put({ geminiKey: 'k1', geminiKeys: ['k1'], chatOpen: true, chatMessages: [], chatInput: 'best team?' });
    const done = c.sendChat();
    for (let i = 0; i < 100 && !c.state.chatMessages.some(m => m.partial); i++) await new Promise(r => setTimeout(r, 100));
    out.partial = (c.state.chatMessages.find(m => m.partial) || {}).content || '';
    release();
    await done;
    for (let i = 0; i < 100 && c.state.chatBusy; i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 500));
    const box = [...document.querySelectorAll('[data-chat-md]')].pop();
    out.html = box && { items: box.querySelectorAll('li').length, bold: box.querySelectorAll('strong').length, links: [...box.querySelectorAll('a')].map(a => a.href), images: box.querySelectorAll('img').length, text: box.textContent };
    const name = box && box.querySelector('[data-chat-mon]');
    if (name) name.click();
    out.opened = opened;
    return out;
  });
  const body = got.sent[0] || { generationConfig: {}, contents: [{ parts: [] }] };
  t.eq('the chat is not told to think little', body.generationConfig.thinkingConfig, { includeThoughts: true });
  t.ok('it has room to answer and may search', body.generationConfig.maxOutputTokens === 16384 && !!body.tools, body.generationConfig);
  t.ok('the answer shows before it is whole', /Clefable/.test(got.partial) && !/secret thought|made\.up|Good luck/.test(got.partial), got.partial);
  const h = got.html || {};
  t.eq('a list, a bold name, no picture from the text', [h.items > 0, h.bold > 0, h.images], [true, true, 0]);
  t.eq('the only web link is the one Google returned', h.links, ['https://pvpoke.com/a%28b%29']);
  t.ok('no thoughts and no made-up address in the answer', !!h.text && !/secret thought|made\.up/.test(h.text) && /here/.test(h.text), h.text);
  t.eq('the Pokemon name opens the best copy’s page', got.opened, 1493);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close(); t.exit();
})().catch(e => { console.error(e); process.exit(1); });
