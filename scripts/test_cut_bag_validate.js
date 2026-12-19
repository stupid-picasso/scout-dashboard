#!/usr/bin/env node
/**
 * test_cut_bag_validate.js - cutTarget and bagCapacity read from the cloud, a device copy or a backup are a whole number 1..5000,
 * else the default (300 / none set). Both the schema rows and the restore path use the same cleaners.
 * USAGE: node scripts/test_cut_bag_validate.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const Sim = makeClass(SRC, ['cleanCutTarget', 'cleanBagCapacity', 'SYNC_SCHEMA', 'dataFields'], {});
const a = new Sim();
a.state = {};
const norm = key => { const f = a.dataFields().find(x => x.key === key); return v => (f.norm ? f.norm(v, a) : v); };
const cut = norm('cutTarget'), bag = norm('bagCapacity');
t.eq('V1 a good cut target is kept', [cut(250), cut(1), cut(5000)], [250, 1, 5000]);
t.eq('V2 bad cut targets fall back to 300', [cut(0), cut(-5), cut(5001), cut(1e9), cut(2.5), cut(NaN), cut(Infinity), cut('400'), cut({}), cut(null)], [300, 300, 300, 300, 300, 300, 300, 300, 300, 300]);
t.eq('V3 a good bag size is kept, none stays none', [bag(1500), bag(1), bag(5000), bag(null)], [1500, 1, 5000, null]);
t.eq('V4 bad bag sizes fall back to none', [bag(0), bag(-1), bag(5001), bag(7.5), bag(NaN), bag('1500'), bag(1e12)], [null, null, null, null, null, null, null]);
t.ok('V5 a backup restore cleans both too', /next\.cutTarget = this\.cleanCutTarget\(next\.cutTarget\)/.test(SRC) && /next\.bagCapacity = this\.cleanBagCapacity\(next\.bagCapacity\)/.test(SRC));
t.exit();
