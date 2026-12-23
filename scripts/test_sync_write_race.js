#!/usr/bin/env node
/**
 * test_sync_write_race.js - two ONLINE devices saving within moments of each other must not replace each other's write. Real source members,
 * two stand-in devices and a fake Firestore with transactions and delayed snapshot delivery (never the real one). No browser, no network.
 * USAGE: node scripts/test_sync_write_race.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const t = checker();
const SRC = readSrc();
const NAMES = ['cloudWrite', 'movedSinceRead', 'mergeSyncList', 'mergeRemoteWhileDirty', 'syncEntries', 'syncDelta', 'syncBaseFrom', 'dropRenumbered', 'readBeforeWrite', 'changedSyncKeys',
  'syncItemKey', 'SYNC_MERGE_KEYS', 'cleanElements', 'SYNC_SCHEMA', 'dataFields', 'schemaDefaults', 'SYNC_KEYS', 'mergeIvOverrides', 'sanitizeRoster', 'componentDidUpdate', 'queueCloudPush',
  'pushCloud', 'applyRemote', 'buildCloudBlob', 'unpackCloudBlob', 'chunkString', 'lzPack', 'lzUnpack', 'packText', 'unpackText', 'PACKED_KEYS', 'attachCloudListener',
  'detachCloudListener', 'queueLocalSave', 'subscribeCloudDoc', 'bindCloudVisibility', 'onAuthChange', 'forgetAccount', 'cloudUserFrom', 'dropPlainCopy', 'rosterCountIn', 'localCopyKey',
  'secretScrubFields', 'scrubCloudSecrets', 'SECRET_CLOUD_FIELDS', 'tsMillis', 'snapClockKey', 'readSnapClock', 'cleanSnapshotIndex', 'flushLocalSave', 'syncMetaKey',
  'hashSig', 'writeSyncMeta', 'offlineOverrides', 'scheduleCloudRetry', 'pokemonCountOf', 'pokemonCountNow', 'noteRemoteCount', 'saveGuardCheck', 'blockSave', 'noteSaved', 'allowErase', 'lkgKey', 'readLkg', 'writeLkg', 'EMPTY_USER_DATA'];

const tick = () => new Promise(r => setImmediate(r));
const clone = o => JSON.parse(JSON.stringify(o));
const DEL = { __del: 1 }, TS = { __ts: 1 };
// Firestore hands map fields back with their keys in its own order, not the writer's.
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);

function makeEnv() {
  const env = { now: Date.UTC(2026, 11, 7, 12), timers: [], seq: 0, doc: null, ver: 0, devices: [] };
  env.setTimeout = (fn, ms) => { const id = ++env.seq; env.timers.push({ id, at: env.now + (ms || 0), fn }); return id; };
  env.clearTimeout = id => { env.timers = env.timers.filter(x => x.id !== id); };
  env.sleep = ms => new Promise(r => env.setTimeout(r, ms));
  env.advance = async ms => {
    const end = env.now + ms;
    for (;;) {
      for (let i = 0; i < 20; i++) await tick();
      const due = env.timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      env.timers = env.timers.filter(x => x !== due); env.now = Math.max(env.now, due.at); due.fn();
    }
    env.now = end;
  };
  env.commit = (data, o) => {
    const next = o && o.merge ? { ...(env.doc || {}) } : {};
    Object.keys(data).forEach(k => { const v = data[k]; if (v && v.__del) delete next[k]; else next[k] = v && v.__ts ? env.now : clone(v); });
    env.doc = next; env.ver++;
    env.devices.forEach(d => d.deliver());
  };
  env.read = () => (env.doc ? sorted(env.doc) : null);
  return env;
}
const snapOf = data => ({ exists: !!data, data: () => clone(data), metadata: { hasPendingWrites: false, fromCache: false } });
function device(env, opts) {
  opts = opts || {};
  const store = opts.store || {};
  const d = { store, events: {}, listeners: [], hold: false, held: false, dead: false, lag: 0, sets: 0, txRuns: 0, txCommits: 0 };
  env.devices.push(d);
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const document = d.document = { hidden: false, addEventListener: (e, fn) => { d.events[e] = fn; } };
  const navigator = d.navigator = { onLine: true };
  const window = { dispatchEvent() {}, addEventListener: (e, fn) => { d.events[e] = fn; } };
  const Sim = makeClass(SRC, NAMES, { firebase: { firestore: { FieldValue: { delete: () => DEL, serverTimestamp: () => TS } } }, localStorage, document, window, navigator,
    Date: class extends Date { static now() { return env.now; } }, setTimeout: env.setTimeout, clearTimeout: env.clearTimeout,
    btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary') });
  class App extends Sim {
    setState(u, cb) { this.state = { ...this.state, ...(typeof u === 'function' ? u(this.state) : u) }; this.componentDidUpdate({}); if (cb) cb(); }
    noteLocalSave() {} persistSecretsIfChanged() {} authSettled() {} linkPendingCredential() {}
    normalizeCandyInventory(v) { return v; } ensureSnapshotIndex() { return Promise.resolve(); } autoSnapshot() {}
  }
  const app = d.app = new App();
  d.deliver = () => { if (d.hold) { d.held = true; return; } d.listeners.slice().forEach(l => l(snapOf(env.read()))); };
  d.release = () => { d.hold = false; if (d.held) { d.held = false; d.deliver(); } };
  const docRef = {
    get: async () => { if (d.dead) throw Object.assign(new Error('offline'), { code: 'unavailable' }); return snapOf(env.read()); },
    // A plain write reaches the server after `lag`; with no network it waits, as the SDK queue does.
    set: async (data, o) => { d.sets++; if (d.lag) await env.sleep(d.lag); while (d.dead) await env.sleep(1000); env.commit(data, o); },
    onSnapshot: cb => { d.listeners.push(cb); Promise.resolve().then(() => { if (d.listeners.includes(cb)) cb(snapOf(env.read())); }); return () => { d.listeners = d.listeners.filter(x => x !== cb); }; }
  };
  app.db = { collection: () => ({ doc: () => docRef }) };
  // Optimistic concurrency as Firestore does it: rerun when the document changed between the read and the commit; fails with no network.
  if (!opts.noTx) app.db.runTransaction = async fn => {
    for (let i = 0; i < 5; i++) {
      d.txRuns++;
      if (d.dead) throw Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' });
      let seen = null; const writes = [];
      const out = await fn({ get: async () => { seen = env.ver; return snapOf(env.read()); }, set: (ref, data, o) => writes.push([data, o]) });
      if (d.lag) await env.sleep(d.lag);
      if (env.ver !== seen) continue;
      writes.forEach(w => env.commit(w[0], w[1])); if (writes.length) d.txCommits++;
      return out;
    }
    throw Object.assign(new Error('contention'), { code: 'aborted' });
  };
  app.state = { ...app.schemaDefaults(false), cloudUser: null, syncStatus: '', snapshots: [] };
  app._localRestoreDone = true;
  d.signIn = async () => { app.onAuthChange({ uid: 'u1', providerData: [] }); await env.advance(3000); };
  d.set = patch => app.setState(patch);
  d.cloud = k => app.unpackCloudBlob(clone(env.doc))[k];
  return d;
}
const mon = (i, name) => ({ idx: i, name: name || 'Mon' + i, dex: i, cp: 100 + i });
const iv = n => ({ atk: n, def: n, sta: n });
const start = async (opts) => {
  const env = makeEnv();
  const A = device(env, opts);
  await A.signIn();
  A.set({ roster: [mon(1), mon(2), mon(3)], ivOverrides: { 1: iv(1) }, events: [{ id: 'e0', name: 'base' }], removedIds: [] });
  await env.advance(5000);
  const B = device(env, opts);
  await B.signIn();
  return { env, A, B };
};
const keys = o => Object.keys(o || {}).sort().join();
const evs = l => (l || []).map(e => e.id).sort().join();
const rows = l => (l || []).map(p => p.idx + ':' + p.cp).sort().join();
// Both edits must be in the cloud copy and on both devices.
function both(name, A, B, field, fmt, want) {
  t.eq(name + ' (cloud)', fmt(A.cloud(field)), want);
  t.eq(name + ' (device A)', fmt(A.app.state[field]), want);
  t.eq(name + ' (device B)', fmt(B.app.state[field]), want);
}

async function main() {
  { // R1 B saves before A's write has reached it.
    const { env, A, B } = await start();
    B.hold = true;
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) }, events: [{ id: 'e0', name: 'base' }, { id: 'ea' }] });
    await env.advance(2000);
    B.set({ ivOverrides: { 1: iv(1), 3: iv(3) }, events: [{ id: 'e0', name: 'base' }, { id: 'eb' }] });
    await env.advance(5000); B.release(); await env.advance(10000);
    both('R1 keyed values', A, B, 'ivOverrides', keys, '1,2,3');
    both('R1 lists', A, B, 'events', evs, 'e0,ea,eb');
    t.ok('R1 B ends saved', !B.app._dirtyUntilPush, B.app.state.syncStatus);
  }
  { // R2 A's write lands while B's own write is on the wire.
    const { env, A, B } = await start();
    B.lag = 4000;
    B.set({ roster: [mon(1), { ...mon(2), cp: 999 }, mon(3)] });
    await env.advance(2000);
    A.set({ roster: [{ ...mon(1), cp: 888 }, mon(2), mon(3)] });
    await env.advance(30000);
    both('R2 roster rows', A, B, 'roster', rows, '1:888,2:999,3:103');
  }
  { // R3 both save at the same instant.
    const { env, A, B } = await start();
    A.lag = B.lag = 500;
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); B.set({ ivOverrides: { 1: iv(1), 3: iv(3) } });
    await env.advance(30000);
    both('R3 same instant', A, B, 'ivOverrides', keys, '1,2,3');
  }
  { // R4 a removal on one and an addition on the other; the same entry changed on both (the later save wins).
    const { env, A, B } = await start();
    B.hold = true;
    A.set({ events: [], ivOverrides: { 1: iv(7), 2: iv(2) } });
    await env.advance(2000);
    B.set({ events: [{ id: 'e0', name: 'base' }, { id: 'eb' }], ivOverrides: { 1: iv(9) } });
    await env.advance(5000); B.release(); await env.advance(10000);
    both('R4 removal stays removed, addition stays', A, B, 'events', evs, 'eb');
    both('R4 other entry kept', A, B, 'ivOverrides', keys, '1,2');
    t.eq('R4 same entry: the later save wins', A.cloud('ivOverrides')['1'], iv(9));
  }
  { // R5 B edits again while its transaction is running.
    const { env, A, B } = await start();
    B.hold = true;
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); await env.advance(2000);
    B.lag = 3000;
    B.set({ ivOverrides: { 1: iv(1), 3: iv(3) } }); await env.advance(2000);
    B.set({ ivOverrides: { 1: iv(1), 3: iv(3), 4: iv(4) } });
    await env.advance(30000); B.release(); await env.advance(10000);
    both('R5 edit during the write', A, B, 'ivOverrides', keys, '1,2,3,4');
  }
  { // R6 offline (the browser says so): nothing is sent, on reconnect the copy is read and merged, then written.
    const { env, A, B } = await start();
    B.navigator.onLine = false; B.dead = true; B.hold = true;
    const before = B.txRuns + B.sets;
    B.set({ ivOverrides: { 1: iv(1), 3: iv(3) } }); await env.advance(5000);
    t.eq('R6 offline: nothing sent', B.txRuns + B.sets, before);
    t.ok('R6 offline: the edit waits on the device', B.app._dirtyUntilPush && !!B.store['scout.syncMeta.v1.u1'], Object.keys(B.store));
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); await env.advance(5000);
    B.navigator.onLine = true; B.dead = false; if (B.events.online) B.events.online(); await env.advance(5000); B.release(); await env.advance(10000);
    both('R6 after reconnect', A, B, 'ivOverrides', keys, '1,2,3');
  }
  { // R7 the browser says online but the server cannot be reached: nothing is written blind, the retry merges.
    const { env, A, B } = await start();
    B.dead = true; B.hold = true;
    B.set({ ivOverrides: { 1: iv(1), 3: iv(3) } }); await env.advance(5000);
    t.ok('R7 failed write stays dirty with a device copy', B.app._dirtyUntilPush && !!B.store['scout.syncMeta.v1.u1'], B.app.state.syncStatus);
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); await env.advance(5000);
    B.dead = false; await env.advance(11 * 60 * 1000); B.release(); await env.advance(10000);
    both('R7 after the retry', A, B, 'ivOverrides', keys, '1,2,3');
  }
  { // R8 an explicit write (CLEAR ROSTER, restore) still replaces: it is not merged back.
    const { env, A, B } = await start();
    B.hold = true;
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); await env.advance(2000);
    B.app.allowErase(); B.set({ roster: [], ivOverrides: {} }); await env.advance(5000);
    t.eq('R8 explicit write wins', [rows(B.cloud('roster')), keys(B.cloud('ivOverrides'))], ['', '']);
  }
  { // R9 nobody else writing: one transaction per save, no retries, although the server returns map keys in another order.
    const { env, A } = await start();
    A.set({ ivOverrides: { b: { sta: 1, atk: 2 }, a: { def: 3, atk: 4 } } }); await env.advance(5000);
    const runs = A.txRuns;
    A.set({ ivOverrides: { b: { sta: 1, atk: 2 }, a: { def: 3, atk: 5 } } }); await env.advance(20000);
    t.eq('R9 one transaction', A.txRuns - runs, 1);
    t.ok('R9 saved', !A.app._dirtyUntilPush && A.cloud('ivOverrides').a.atk === 5, A.app.state.syncStatus);
  }
  { // R10 an SDK without transactions keeps the old plain write.
    const { env, A } = await start({ noTx: true });
    const sets = A.sets;
    A.set({ ivOverrides: { 5: iv(5) } }); await env.advance(5000);
    t.ok('R10 plain write', A.sets === sets + 1 && keys(A.cloud('ivOverrides')) === '5' && !A.app._dirtyUntilPush, A.app.state.syncStatus);
  }
  { // R11 A loads a different file: B's IVs for the old row numbers must not land on A's new rows.
    const { env, A, B } = await start();
    B.hold = true;
    A.set({ roster: [{ ...mon(1, 'Other'), dex: 90 }, { ...mon(2, 'Else'), dex: 91 }, { ...mon(3, 'New'), dex: 92 }], ivOverrides: {} });
    await env.advance(2000);
    B.set({ ivOverrides: { 1: iv(1), 3: iv(3) } }); await env.advance(5000); B.release(); await env.advance(10000);
    t.eq('R11 no old-row IVs on the new roster', [keys(A.cloud('ivOverrides')), A.cloud('roster').map(p => p.name).join()], ['', 'Other,Else,New']);
  }
  { // R12 a change undone while the first write is still on the wire is saved as undone.
    const { env, A } = await start();
    A.lag = 8000;
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); await env.advance(2000);
    A.set({ ivOverrides: { 1: iv(1) } }); await env.advance(40000);
    t.eq('R12 undone while in flight', [keys(A.cloud('ivOverrides')), keys(A.app.state.ivOverrides), A.app._dirtyUntilPush], ['1', '1', false]);
  }
  { // R13 the account is left while a write that has to be redone is on the wire: nothing of it is merged into what comes next.
    const { env, A, B } = await start();
    B.hold = true;
    A.set({ ivOverrides: { 1: iv(1), 2: iv(2) } }); await env.advance(2000);
    B.lag = 3000; B.set({ ivOverrides: { 1: iv(1), 3: iv(3) } }); await env.advance(2000);
    B.app.onAuthChange(null); await env.advance(20000);
    t.ok('R13 nothing merged after sign-out', !B.app.state.ivOverrides['2'] && keys(A.cloud('ivOverrides')) === '1,2', B.app.state.ivOverrides);
  }
  t.exit();
}
main().catch(e => { console.log(e); process.exit(1); });
