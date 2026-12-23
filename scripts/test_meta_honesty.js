#!/usr/bin/env node
/**
 * test_meta_honesty.js - the meta list says plainly that the sim blends in PvPoke's published counter lists.
 *   K1 the builder's CAVEAT, K2 the committed data/meta_signals.json caveat, (the page shows no sim number, so it needs no legend)
 *   K4 the text the existing checks pin is still there (hint only, not player usage)
 * USAGE: node scripts/test_meta_honesty.js     SCOUT_SRC / BUILDER_SRC / DATA_FILE point at other copies (old-code proof)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const t = checker();
const ROOT = path.dirname(__dirname);
const builder = fs.readFileSync(process.env.BUILDER_SRC || path.join(ROOT, 'scripts', 'build_meta_list.js'), 'utf8');
const data = JSON.parse(fs.readFileSync(process.env.DATA_FILE || path.join(ROOT, 'data', 'meta_signals.json'), 'utf8'));
const says = s => /PvPoke.s published counter lists/.test(s) && /not (an )?independent/.test(s);
const cav = /const CAVEAT = '([^']*)'/.exec(builder);
t.ok('K1 the builder CAVEAT says it', !!cav && says(cav[1]), cav && cav[1]);
t.ok('K2 data/meta_signals.json caveat says it', says(String(data.caveat)), data.caveat);
t.eq('K2 and it is the builder\'s text, so a rebuild changes nothing', data.caveat, cav && cav[1]);
t.ok('K4 the pinned wording is kept', !!cav && /hint only/.test(cav[1]) && /not player usage/.test(cav[1]));
t.exit();
