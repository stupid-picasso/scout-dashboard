#!/usr/bin/env node
/**
 * test_ios_count.js - the floating window of the iOS app shows how many Pokemon were read this session, to compare with the game:
 * only rows Save to roster would keep (name, CP and HP), and a Pokemon looked at again counts once.
 */
const fs = require('fs'), path = require('path');
const { checker, REPO } = require('./lib/testkit');
const DIR = path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin');
const createReader = require(path.join(DIR, 'reader.js'));
const t = checker();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const detail = (name, cp, kg) => [line(cp, 0.5, 0.1), line(name, 0.5, 0.44, 0.4, 0.035), line('109 / 109 HP', 0.5, 0.495, 0.3),
  line(kg, 0.18, 0.56), line('0.87m', 0.82, 0.56), line('WEIGHT', 0.18, 0.585), line('HEIGHT', 0.82, 0.585)].filter(l => l.t);
const feed = (r, lines, n = 4) => { for (let i = 0; i < n; i++) r.feed(lines, W, H); };

const r = createReader();
const count = mode => (typeof r.count === 'function' ? r.count(mode || 'details') : 'no count');
t.eq('nothing read yet', count(), 0);
feed(r, detail('Cramorant', 'CP1191', '20.69kg'));
t.eq('one Pokemon', count(), 1);
feed(r, detail('Pidgey', 'CP312', '1.80kg'));
feed(r, detail('Cramorant', 'CP1191', '20.69kg'));
t.eq('two, the first looked at again counts once', count(), 2);
r.load(JSON.stringify({ reads: [{ id: 'a', name: 'Pidgey', cp: 312, hp: '50 / 50' }, { id: 'b', name: 'Zubat', hp: '40 / 40' }, { id: 'c', name: '', cp: 9, hp: '10 / 10' }],
  ivs: [{ id: 'd', name: 'Abra', cp: 100, hp: 30, iv: [1, 2, 3] }], keeps: [] }));
t.eq('a row without CP or name is not counted', count(), 1);
t.eq('Read IVs counts the appraisals', [count('ivs'), count('keep')], [1, 0]);
t.eq('the two lines of marks are unchanged', r.panel('details').some(l => /^#/.test(l)), false);

const src = f => fs.readFileSync(path.join(DIR, f), 'utf8');
t.ok('the app adds the count to the window lines', /invokeMethod\("count"/.test(src('TextReader.swift')));
t.ok('the window draws it in its own column, at a size that stays readable', /last\.hasPrefix\("#"\)/.test(src('ReaderPanel.swift')) && /write\(String\(last\.dropFirst\(\)\)[^\n]*96, \.white\)/.test(src('ReaderPanel.swift')));
t.exit();
