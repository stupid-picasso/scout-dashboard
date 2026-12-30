#!/usr/bin/env node
/**
 * test_ios_reader_trade.js - iPhone reader: a lucky Pokemon keeps its own name; "OBTAINED IN A TRADE" marks it traded;
 * a candy count seen on one frame mid-swipe gives way to the page's own, also with "XL" in Cyrillic letters; a half read
 * that mixes two Pokemon of one species is not listed.
 */
const path = require('path');
const createReader = require(path.join(__dirname, '..', 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const { checker } = require('./lib/testkit');
const t = checker(), W = 1206, H = 2622;
const line = (text, x, y, w = 0.2, h = 0.016) => ({ t: text, x: x - w / 2, y: y - h / 2, w, h });
const head = (name, cp, hp, extra = []) => [line('CP' + cp, 0.5, 0.07), line(name, 0.5, 0.42, 0.18, 0.03), ...extra, line(hp + ' / ' + hp + ' HP', 0.5, 0.49, 0.16)];
const body = (kg, m) => [line(kg, 0.2, 0.57, 0.19), line('WEIGHT', 0.2, 0.59, 0.12), line(m, 0.8, 0.57, 0.1), line('HEIGHT', 0.8, 0.59, 0.11)];
const candy = (name, n, xl, label = 'CANDY XL') => [line(n, 0.5, 0.66, 0.05), line(name + ' CANDY', 0.5, 0.68, 0.24), line(xl, 0.82, 0.66, 0.05), line(name + ' ' + label, 0.82, 0.68, 0.25), ...(label === 'CANDY' ? [line('\u0425L', 0.82, 0.70, 0.04)] : [])];
const feed = (r, lines, n = 1) => { for (let i = 0; i < n; i++) r.feed(lines, W, H, {}); };
const cut = x => (x.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g) || []).map(v => v.replace(/,$/, '').replace(/^"|"$/g, ''));
const rows = r => r.text().split('\n').slice(1).filter(Boolean).map(cut);
const col = (r, row, name) => row[r.text().split('\n')[0].split(',').indexOf(name)];

let r = createReader();
const lucky = [...head('Palkia', 2357, 121, [line('LUCKY POKÉMON', 0.5, 0.455, 0.29)]), ...body('613.35kg', '6.3m'), ...candy('PALKIA', '6', '6')];
feed(r, lucky, 4);
t.eq('lucky: its own name, and lucky', [rows(r).length, col(r, rows(r)[0], 'name'), col(r, rows(r)[0], 'lucky')], [1, 'Palkia', 'yes']);
const trade = [line('OBTAINED IN A TRADE', 0.36, 0.66, 0.35), line('picconyan', 0.27, 0.68), line('12/29/2026', 0.29, 0.70), line('REMOTELY CAUGHT AT A RAID', 0.42, 0.74, 0.47), line('Osaka, Osaka, Japan', 0.38, 0.76, 0.39), line('11/23/2024', 0.29, 0.79)];
feed(r, [...head('Palkia', 2357, 121), ...body('613.35kg', '6.3m'), ...trade], 3);
t.eq('the trade is recorded, the first catch kept', [col(r, rows(r)[0], 'traded'), col(r, rows(r)[0], 'caught'), col(r, rows(r)[0], 'date')], ['yes', 'REMOTELY CAUGHT AT A RAID', '11/23/2024']);

r = createReader();
feed(r, [...head('Shellder', 700, 75), ...body('3.08kg', '0.27m'), ...candy('SHELLDER', '307', '57')]);
feed(r, [...head('Shellder', 700, 75), ...body('3.08kg', '0.27m'), ...candy('SHELLDER', '307', '19', 'CANDY')], 3);
t.eq('the page\u2019s own candy XL wins over one frame\u2019s', [col(r, rows(r)[0], 'candy'), col(r, rows(r)[0], 'candyXL')], ['307', '19']);

r = createReader();
const moves = [line('Astonish', 0.25, 0.8), line('Low Sweep', 0.25, 0.84, 0.24)];
r.setData({ species: {}, cpm: [], fast: ['Astonish'], charged: ['Low Sweep'] });
feed(r, [...head('Aipom', 558, 82), ...body('13.65kg', '0.79m'), ...moves], 4);
feed(r, [...head('Aipom', 558, 82), ...body('19.24kg', '0.79m')], 4);
feed(r, [...head('Aipom', 562, 81), ...body('19.24kg', '0.94m'), ...moves], 4);
t.eq('the mix of two pages is not listed', rows(r).map(x => col(r, x, 'cp') + ' ' + col(r, x, 'weight')), ['558 13.65kg', '562 19.24kg']);
t.exit();
