#!/usr/bin/env node
/**
 * test_ios_keep_no_shiny.js - iPhone reader: Keep or transfer does not look for shiny sparkles (the owner never transfers a
 * shiny; an import still reads it, and the transfer text says !shiny).
 */
const fs = require('fs'), path = require('path');
const file = path.join(__dirname, '..', 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js');
const createReader = require(file);
const { checker } = require('./lib/testkit');
const t = checker(), W = 1206, H = 2622;
const line = (text, x, y, w = 0.2, h = 0.016) => ({ t: text, x: x - w / 2, y: y - h / 2, w, h });
const page = [line('CP337', 0.5, 0.07), line('Ralts', 0.5, 0.42, 0.18, 0.03), line('76 / 76 HP', 0.5, 0.49, 0.16)];
const r = createReader();
t.eq('an import asks for the sky', r.wantsSky(page), true);
r.setMode('keep');
t.eq('keep or transfer does not', r.wantsSky(page), false);
t.ok('no verdict says maybe shiny', !/maybe shiny/.test(fs.readFileSync(file, 'utf8')), '');
t.exit();
