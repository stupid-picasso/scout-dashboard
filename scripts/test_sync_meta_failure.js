#!/usr/bin/env node
/**
 * test_sync_meta_failure.js - when the offline-edit baseline (syncMeta) cannot be written, the app says the device copy is not safe
 * (noteLocalSave(true)) instead of failing silently, so a restart does not quietly replace offline edits with the cloud copy.
 * USAGE: node scripts/test_sync_meta_failure.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const t = checker();
const META = 'scout.syncMeta.v1.u1';
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { if (k === META) throw new Error('QuotaExceededError'); store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const Sim = makeClass(readSrc(), ['writeSyncMeta', 'syncMetaKey', 'hashSig', 'noteLocalSave', 'SYNC_MERGE_KEYS'], { localStorage });
const a = new Sim();
a.state = { localSaveFailed: false };
const calls = [];
a.setState = o => { calls.push(o); Object.assign(a.state, o); };
a._dirtyUntilPush = true; a._syncBase = { roster: [1], stardustBalance: 5 };
a.writeSyncMeta('u1');
t.eq('M1 a failed meta write marks the device copy as not saved', a.state.localSaveFailed, true);
a.state.localSaveFailed = false; calls.length = 0;
a._dirtyUntilPush = false;
a.writeSyncMeta('u1');
t.eq('M2 nothing to remember: no warning', a.state.localSaveFailed, false);
t.exit();
