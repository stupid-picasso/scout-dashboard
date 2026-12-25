#!/usr/bin/env node
/**
 * test_r13_import.js - audit r13 data, gaps 2 and 4:
 *   CSV  a CSV from another app keeps the rows a video scan added, so a Pokemon the file also lists shows twice. Those scan rows are listed and
 *        removed only on a tap (with undo); the file row stays and takes the owner's marks; a scan row that is not in the file is kept.
 *   UP   a re-scan after a power-up updates the row it already has when exactly one row fits and weight and height agree; otherwise (no size,
 *        two rows, an evolution) the receipt asks, and nothing is merged without a tap.
 *   node scripts/test_r13_import.js
 */
const fs = require('fs'), os = require('os'), path = require('path');
const { checker } = require('./lib/testkit');
const t = checker();

const HEAD = 'Name,CP,HP,Atk IV,Def IV,Sta IV,Level Min,Level Max,Weight,Height,Favorite';

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ feed: false, width: 390, height: 844 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r13imp-'));
  const wait = ms => s.page.waitForTimeout(ms);

  // One Pokemon as the game would show it at a level.
  const at = (name, ivs, level, extra) => s.logic((l, a) => {
    const M = l.mechanics, base = M.BASE_STATS[M.resolveDexByName(a.name)];
    return { name: a.name, cp: M.cpFor(base, a.ivs, a.level), hp: M.hpFor(base, a.ivs[2], a.level), ivs: a.ivs, level: a.level, ...a.extra };
  }, { name, ivs, level, extra: extra || {} });
  const line = p => [p.name, p.cp, p.hp, ...p.ivs, p.level, p.level, p.weight || '', p.height || '', p.favorite ? '1' : ''].join(',');
  // A scan read: no IVs, as from the detail screen.
  const read = p => ({ name: p.name, cp: p.cp, hp: p.hp, ...(p.weight ? { weight: p.weight, height: p.height } : {}) });
  const csv = rows => [HEAD, ...rows.map(line)].join('\n');
  let files = 0;
  const load = async rows => { const f = path.join(dir, 'r' + (files++) + '.csv'); fs.writeFileSync(f, csv(rows)); await s.load(f); };
  const reset = () => s.logic(l => l.setState({ roster: [], addedPokemon: [], ivOverrides: {}, removedIds: [], lastImport: null, importSheetOpen: false, pendingConfirm: null }));
  const scan = reads => s.logic((l, items) => { window.__noImportGate = true; const r = l.mergeVideoImport(items); return { updated: r.updated, inserted: r.inserted }; }, reads);
  const box = () => s.logic(l => l.effectiveRosterForMatch().map(p => ({ idx: p.idx, name: p.name, cp: p.cp, atk: p.atkIV, fav: !!p.favorite })));
  const receipt = () => s.logic(l => ({ pairs: ((l.state.lastImport && l.state.lastImport.pairs) || []).map(p => p.ocp + '>' + p.ncp), open: !!l.state.importSheetOpen }));

  const size = { weight: '31.20kg', height: '1.11m' };
  const machop = await at('Machop', [10, 11, 12], 20, size), machopUp = await at('Machop', [10, 11, 12], 24, size);

  // ---- UP: one row, same size ----
  await load([machop, await at('Gastly', [1, 2, 3], 15)]);
  t.eq('UP the powered-up read updates its row', await scan([read(machopUp)]), { updated: 1, inserted: 0 });
  let b = await box();
  t.eq('UP no duplicate: two rows, the new CP, the IVs kept', [b.length, b.filter(p => p.name === 'Machop').map(p => [p.cp, p.atk])], [2, [[machopUp.cp, 10]]]);
  await s.logic(l => l.revertImportRow(l.state.lastImport.rows[0].idx)); await wait(400);
  t.eq('UP the receipt Undo puts the old CP back', (await box()).find(p => p.name === 'Machop').cp, machop.cp);

  // ---- UP: no size on the read, so it asks ----
  await reset(); await load([machop]);
  t.eq('ASK without weight and height it is added', await scan([read({ ...machopUp, weight: '' })]), { updated: 0, inserted: 1 });
  t.eq('ASK and the receipt opens with the question', await receipt(), { pairs: [machop.cp + '>' + machopUp.cp], open: true });
  await s.logic(l => { const q = (l.state.lastImport.pairs || [])[0]; if (q) l.mergePowerUp(q.n, q.o); }); await wait(400);
  t.eq('ASK merging leaves one row with the measured IVs', (await box()).map(p => [p.cp, p.atk]), [[machopUp.cp, 10]]);

  // ---- UP: two rows fit ----
  const older = await at('Machop', [10, 11, 12], 18, size);
  await reset(); await load([machop, older]);
  t.eq('TWO two rows fit: nothing is updated by itself', await scan([read(machopUp)]), { updated: 0, inserted: 1 });
  t.eq('TWO both are offered', (await receipt()).pairs.sort(), [machop.cp + '>' + machopUp.cp, older.cp + '>' + machopUp.cp].sort());
  await s.logic((l, cp) => { const q = (l.state.lastImport.pairs || []).find(p => p.ocp === cp); if (q) l.mergePowerUp(q.n, q.o); }, older.cp); await wait(400);
  t.eq('TWO the chosen row is the one retired', (await box()).map(p => p.cp).sort((x, y) => x - y), [machop.cp, machopUp.cp].sort((x, y) => x - y));

  // ---- UP: another individual ----
  await reset(); await load([machop]);
  await scan([read({ ...machopUp, weight: '19.99kg' })]);
  t.eq('OTHER a different weight is a different Pokemon: added, no question', [(await box()).length, (await receipt()).pairs.length], [2, 0]);

  // ---- UP: evolved ----
  const spearow = await at('Spearow', [15, 14, 13], 20), fearow = await at('Fearow', [15, 14, 13], 22);
  await reset(); await load([spearow]);
  t.eq('EVO an evolution is never merged by itself', await scan([read(fearow)]), { updated: 0, inserted: 1 });
  t.eq('EVO the receipt asks', (await receipt()).pairs, [spearow.cp + '>' + fearow.cp]);
  await s.logic(l => { const q = (l.state.lastImport.pairs || [])[0]; if (q) l.mergePowerUp(q.n, q.o); }); await wait(400);
  t.eq('EVO merging leaves one Fearow that keeps the IVs', (await box()).map(p => [p.name, p.cp, p.atk]), [['Fearow', fearow.cp, 15]]);

  // ---- CSV ----
  const eevee = await at('Eevee', [4, 5, 6], 20), pidgey = await at('Pidgey', [7, 8, 9], 10), abra = await at('Abra', [3, 3, 3], 12);
  await reset(); await load([machop]);
  await scan([read(eevee), read(pidgey), read(abra)]);
  await s.logic(l => { const p = l.effectiveRosterForMatch().find(q => q.name === 'Eevee'); l.setState({ ivOverrides: { ...l.state.ivOverrides, [p.idx]: { ...l.state.ivOverrides[p.idx], favorite: true } }, importSheetOpen: false }); });
  t.eq('CSV before: one file row and three scan rows', (await box()).length, 4);
  const other = csv([machop, eevee, pidgey]);   // the other app's export: it does not list the Abra
  const importIt = async () => {
    await s.logic((l, text) => { l.setState({ pendingConfirm: null }); l.importCsvText(text, 'other.csv'); }, other);
    await s.page.getByRole('button', { name: 'REPLACE', exact: true }).click(); await wait(800);
  };
  await importIt();
  const sheet = () => s.logic(l => { const c = l.state.pendingConfirm; return c ? { title: c.title, msg: c.message, actions: c.actions.map(a => a.label) } : null; });
  let c = await sheet();
  t.eq('CSV nothing is removed by itself', (await box()).length, 6);
  t.ok('CSV the two doubles are listed, the Abra is not', !!c && c.msg.includes('Eevee CP ' + eevee.cp) && c.msg.includes('Pidgey CP ' + pidgey.cp) && !c.msg.includes('Abra') && /kept: 1\./.test(c.msg), c);
  await importIt();   // a second import of the same file still offers them
  c = await sheet();
  t.eq('CSV importing again offers them again', !!c && c.actions[0], 'REMOVE 2 SCANNED COPIES');
  const go = s.page.getByRole('button', { name: 'REMOVE 2 SCANNED COPIES', exact: true });
  if (await go.count()) { await go.click(); await wait(800); }
  b = await box();
  t.eq('CSV after the tap: the file rows plus the one that is not in it', b.map(p => p.name).sort(), ['Abra', 'Eevee', 'Machop', 'Pidgey']);
  t.ok('CSV the file row takes the favourite mark', b.some(p => p.name === 'Eevee' && p.fav && !String(p.idx).startsWith('video-')), b);
  const undo = s.page.getByRole('button', { name: 'Undo', exact: true });
  if (await undo.count()) { await undo.first().click(); await wait(800); }
  t.eq('CSV Undo brings the scan copies back', (await box()).length, 6);

  t.eq('no page errors', s.errors || [], []);
  fs.rmSync(dir, { recursive: true, force: true });
  await close();
  t.exit('r13 import: ' + t.n + ' checks, ' + t.fail + ' failed');
})().catch(e => { console.error(e); process.exit(1); });
