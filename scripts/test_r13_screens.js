#!/usr/bin/env node
/* Audit r13 "screens": Sort > Tag stays in Sort, the chat button covers nothing, Box tags and the verdict pill
 * are readable, the detail sheet says things once, and the Best IV codes have a legend. */
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false, sentenceCase: true });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  const page = s.page, wait = () => page.waitForTimeout(700);
  const nav = async (hub, seg) => {
    await page.locator('nav[aria-label=Main] button').filter({ hasText: hub }).click(); await wait();
    if (seg) { await page.locator('.seg button').filter({ hasText: seg }).first().click(); await wait(); }
  };

  await nav('Box', 'Clean up'); await page.locator('.seg2 button').filter({ hasText: 'Tag' }).click(); await wait();
  t.eq('Sort > Tag has no "More" sub-screen header', await page.getByRole('button', { name: '\u2039 More' }).count(), 0);
  await nav('Box');
  const chat = await page.evaluate(() => [...document.querySelectorAll('button[aria-label="Ask the Professor"]')].map(b => { const r = b.getBoundingClientRect(); return { header: !!b.closest('header'), inside: r.left >= 0 && r.right <= innerWidth, w: r.width, h: r.height }; }));
  t.ok('one chat button, in the header, fully on screen, 44 px', chat.length === 1 && chat[0].header && chat[0].inside && chat[0].w >= 44 && chat[0].h >= 44, chat);
  const box = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-swipe-row]')];
    const covered = cards.filter(c => { const v = c.querySelector('[data-verdict]'), i = c.querySelector('[data-sprite] img'); return v && i && v.getBoundingClientRect().top < i.getBoundingClientRect().bottom; }).length;
    const flags = cards.map(c => { const n = c.querySelector('[data-row-name]').nextElementSibling; return n ? n.textContent.trim() : ''; }).filter(Boolean);
    return { cards: cards.length, verdicts: cards.filter(c => c.querySelector('[data-verdict]')).length, covered, flags };
  });
  t.ok('no verdict pill over a sprite', box.verdicts > 0 && box.covered === 0, box);
  t.ok('Box tags are separated and never read "max"', box.flags.length > 0 && box.flags.every(f => !/(^| )max\??( |$)/.test(f) && !/^Mega( \u2713)? (?!\u00b7)/.test(f)), box.flags);

  await s.page.locator('[data-swipe-row]').filter({ hasText: 'Metagross' }).first().click(); await page.waitForTimeout(1200);
  const d = await page.evaluate(() => {
    const el = document.querySelector('[aria-label="Pokemon details"]'), max = el.querySelector('section[aria-label="Max Battles"]');
    return { text: el.innerText, locked: (max.innerText.match(/^Locked$/gm) || []).length, lockedChips: [...max.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Locked').length, zero: el.querySelectorAll('input[placeholder="0"]').length };
  });
  t.ok('no unknown candy count shown as a dash above the inputs', !/XL candy/i.test(d.text), d.text.slice(0, 600));
  t.eq('an unknown candy input does not look like 0', d.zero, 0);
  t.ok('"Locked" is said by the chip only', d.lockedChips === 2 && d.locked === 2, d);
  t.ok('the recommended moves start collapsed', /Recommended moves/.test(d.text) && !/Best for PvP/i.test(d.text), d.text.slice(0, 900));
  await s.call('closeDetail'); await wait();

  await nav('Box', 'Ditto');
  t.ok('Ditto explains G, U and L on screen', /G, U, L: tier in Great, Ultra, Little/.test(await s.text()));
  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
