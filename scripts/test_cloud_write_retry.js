#!/usr/bin/env node
/**
 * test_cloud_write_retry.js - a cloud write refused for a reason other than quota (permission-denied, unavailable...) is retried the same
 * way a quota refusal is: a 10 minute timer and the next "online" event. Real pushCloud/scheduleCloudRetry, a fake Firestore.
 * The hidden-page rule (SYNC-08: a hidden page saves, never reads) is not touched: the retry only writes.
 * USAGE: node scripts/test_cloud_write_retry.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const t = checker();
const tick = () => new Promise(r => setImmediate(r));
async function run(code, message) {
  const listeners = {}, timers = [];
  const window = { addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); }, removeEventListener() {} };
  const setTimeoutF = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  let sets = 0;
  const db = { collection: () => ({ doc: () => ({ set: () => { sets++; return sets === 1 ? Promise.reject(Object.assign(new Error(message), { code })) : Promise.resolve(); } }) }) };
  const firebase = { firestore: { FieldValue: { delete: () => 0, serverTimestamp: () => 0 } } };
  const Sim = makeClass(readSrc(), ['pushCloud', 'scheduleCloudRetry', 'PACKED_KEYS', 'dataFields'], { window, setTimeout: setTimeoutF, clearTimeout() {}, firebase, localStorage: { removeItem() {} }, Date });
  const a = new Sim();
  a.db = db; a._hydrated = true; a.state = { cloudUser: { uid: 'u1' }, roster: [] };
  a.buildCloudBlob = () => ({ roster: [], updatedAt: 1 });
  a.secretScrubFields = () => ({}); a.pokemonCountNow = () => 0; a.queueLocalSave = () => {}; a.noteSaved = () => {};
  a.dataFields = () => []; a.syncMetaKey = () => 'k';
  a.setState = o => Object.assign(a.state, o);
  a.pushCloud();
  for (let i = 0; i < 6; i++) await tick();
  return { a, listeners, timers, sets: () => sets };
}
(async () => {
  for (const [label, code, msg] of [['quota', 'resource-exhausted', 'Quota exceeded'], ['permission-denied', 'permission-denied', 'Missing or insufficient permissions.']]) {
    const r = await run(code, msg);
    t.ok(label + ': the write was attempted and refused', r.sets() === 1 && /^error/.test(r.a.state.syncStatus || ''), r.a.state.syncStatus);
    t.ok(label + ': a retry timer is scheduled', r.timers.some(x => x.ms === 600000), r.timers.map(x => x.ms));
    t.ok(label + ': a retry waits for the online event', (r.listeners.online || []).length === 1, Object.keys(r.listeners));
    if ((r.listeners.online || []).length) {
      r.listeners.online[0]();
      for (let i = 0; i < 6; i++) await tick();
      t.eq(label + ': the online event writes again', r.sets(), 2);
    }
  }
  t.exit();
})();
