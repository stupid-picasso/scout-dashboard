#!/usr/bin/env node
/**
 * test_sync_offline_restart.js - an event added while offline is not lost when the app restarts before it reconnects, and a hidden device
 * does not overwrite the other device's newer events. Real source members, a fake Firestore (never the real one).
 *   R1 offline add, restart, reconnect: the earlier event (in the cloud) and the offline one both survive, and are written up
 *   R2 a roster edit made offline survives the restart; a key not touched offline takes the other device's newer value
 *   R3 nothing unsent: a restart takes the cloud copy as before    R4 a hidden device does not overwrite the shared lists; shown, its edit is merged and saved
 * USAGE: node scripts/test_sync_offline_restart.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker(), eq = t.eq, ok = t.ok;

// ---- the real source, one member at a time ---------------------------------------------------------------------------------
function member(name) {
  const m = new RegExp('\\n  ((?:async )?(?:get )?' + name + '\\(([^)]*)\\) \\{)').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open, q = null;
  for (; j < SRC.length; j++) {
    const c = SRC[j], d = SRC[j + 1];
    if (q) { if (c === '\\') j++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '/' && d === '/') { while (j < SRC.length && SRC[j] !== '\n') j++; continue; }
    if (c === '/' && d === '*') { j = SRC.indexOf('*/', j + 2) + 1; continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) break;
  }
  return SRC.slice(m.index + 1, j + 1);
}
const NAMES = ['mergeSyncList', 'mergeRemoteWhileDirty', 'changedSyncKeys', 'syncItemKey', 'SYNC_MERGE_KEYS', 'cleanElements', 'SYNC_SCHEMA', 'dataFields', 'schemaDefaults', 'SYNC_KEYS', 'EMPTY_USER_DATA', 'mergeIvOverrides', 'sanitizeRoster', 'componentDidUpdate',
  'queueCloudPush', 'pushCloud', 'pushNow', 'syncNow', 'applyRemote', 'buildCloudBlob', 'unpackCloudBlob', 'chunkString', 'lzPack', 'lzUnpack',
  'packText', 'unpackText', 'PACKED_KEYS', 'attachCloudListener', 'detachCloudListener', 'subscribeCloudDoc', 'bindCloudVisibility', 'onAuthChange',
  'forgetAccount', 'cloudUserFrom', 'dropPlainCopy', 'rosterCountIn', 'offerCarry', 'carryUpload', 'carryDiscard', 'localCopyKey', 'secretScrubFields',
  'scrubCloudSecrets', 'SECRET_CLOUD_FIELDS', 'MAX_SNAPSHOTS', 'SNAPSHOT_MIN_GAP_MS', 'snapshotsRef', 'tsMillis', 'snapClockKey', 'readSnapClock',
  'writeSnapClock', 'cleanSnapshotIndex', 'writeSnapshotMeta', 'ensureSnapshotIndex', 'autoSnapshot', 'takeSnapshot', 'restoreSnapshot',
  'flushLocalSave', 'queueLocalSave', 'syncMetaKey', 'hashSig', 'writeSyncMeta', 'offlineOverrides', 'confirmClearRoster', 'confirmRestore', 'SYNCED_STATE_KEYS', 'RESTORE_EXCLUDED_KEYS',
  // new in the save guard; absent from an older source, which is how the old code is proven to fail
  'pokemonCountOf', 'pokemonCountNow', 'noteRemoteCount', 'allowErase', 'lkgKey', 'readLkg', 'writeLkg', 'saveGuardCheck', 'blockSave',
  'saveBlockLoadCloud', 'saveBlockForce', 'noteSaved', 'checkLoadShrink', 'loadWarnRestore', 'loadWarnDismiss', 'snapshotBlobFromRemote'];
const body = NAMES.map(member).filter(Boolean).join('\n');

// ---- fake clock, fake Firestore ---------------------------------------------------------------------------------------------
const tick = () => new Promise(r => setImmediate(r));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };   // a chain of awaited writes needs several turns
function makeEnv() {
  const clock = { now: Date.UTC(2026, 11, 7, 12, 0, 0), timers: [], seq: 0 };
  const env = { clock };
  env.setTimeout = (fn, ms) => { const id = ++clock.seq; clock.timers.push({ id, at: clock.now + (ms || 0), fn }); return id; };
  env.clearTimeout = id => { clock.timers = clock.timers.filter(x => x.id !== id); };
  env.advance = async ms => {
    const end = clock.now + ms;
    for (;;) {
      await settle();
      const due = clock.timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      clock.timers = clock.timers.filter(x => x !== due);
      clock.now = Math.max(clock.now, due.at);
      due.fn();
    }
    clock.now = end; await settle();
  };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }
  env.Date = FakeDate;
  const store = new Map(), listeners = new Map(), writes = [];
  const DEL = { __del: 1 }, TS = { __ts: 1 };
  const clone = o => JSON.parse(JSON.stringify(o));
  const fsx = env.fs = { store, writes, failSnapshotSets: false, holdInitial: false };
  const snapOf = (p, meta) => {
    const d = store.get(p);
    return { id: p.split('/').pop(), exists: !!d, data: () => (d ? clone(d) : undefined), metadata: { hasPendingWrites: false, fromCache: false, ...(meta || {}) } };
  };
  const emit = (p, meta) => { (listeners.get(p) || []).slice().forEach(cb => cb(snapOf(p, meta))); };
  fsx.emit = emit;
  // What the SDK does offline or when the server is slow: answer from the cache, where this document is not.
  fsx.emitCacheMiss = p => { const real = store.get(p); store.delete(p); emit(p, { fromCache: true }); if (real) store.set(p, real); };
  const docRef = p => ({
    path: p, id: p.split('/').pop(),
    collection: c => colRef(p + '/' + c),
    get: async () => snapOf(p),
    set: async (data, o) => {
      if (/\/snapshots\//.test(p) && fsx.failSnapshotSets) throw new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.');
      const cur = store.get(p) || {};
      const next = o && o.merge ? { ...cur } : {};
      Object.keys(data).forEach(k => {
        const v = data[k];
        if (v && v.__del) delete next[k]; else if (v && v.__ts) next[k] = clock.now; else next[k] = clone({ v }).v;
      });
      store.set(p, next);
      writes.push({ path: p, at: clock.now, count: env.countOf(next), keys: Object.keys(data) });
      await tick();
      if (!/\/snapshots\//.test(p)) emit(p);
    },
    delete: async () => { store.delete(p); },
    onSnapshot: (cb) => {
      if (!listeners.has(p)) listeners.set(p, []);
      listeners.get(p).push(cb);
      if (!fsx.holdInitial) Promise.resolve().then(() => { if ((listeners.get(p) || []).includes(cb)) cb(snapOf(p)); });
      return () => { listeners.set(p, (listeners.get(p) || []).filter(x => x !== cb)); };
    }
  });
  const colRef = p => {
    const rows = () => [...store.keys()].filter(k => k.startsWith(p + '/') && k.split('/').length === p.split('/').length + 1);
    const q = (o) => ({
      orderBy: (f, dir) => q({ ...o, f, dir }), limit: n => q({ ...o, n }),
      get: async () => {
        let ds = rows().map(k => ({ id: k.split('/').pop(), data: () => clone(store.get(k)) }));
        if (o.f) ds.sort((a, b) => (o.dir === 'desc' ? -1 : 1) * ((a.data()[o.f] || 0) - (b.data()[o.f] || 0)));
        if (o.n) ds = ds.slice(0, o.n);
        return { docs: ds };
      }
    });
    return { path: p, doc: id => docRef(p + '/' + id), ...q({}) };
  };
  fsx.api = { collection: c => colRef(c) };
  fsx.snapshotIds = uid => [...store.keys()].filter(k => k.startsWith('scoutUsers/' + uid + '/snapshots/')).map(k => k.split('/').pop()).sort();
  fsx.snapshots = uid => fsx.snapshotIds(uid).map(id => ({ id, ...store.get('scoutUsers/' + uid + '/snapshots/' + id) }));
  fsx.doc = uid => store.get('scoutUsers/' + uid);
  fsx.FieldValue = { delete: () => DEL, serverTimestamp: () => TS };
  return env;
}

const factory = new Function('firebase', 'localStorage', 'document', 'window', 'Date', 'setTimeout', 'clearTimeout', 'btoa', 'atob',
  `return class Sim {\n${body}\n}`);

const mon = (i, o) => ({ idx: i, name: 'Mon' + i, dex: (i % 150) + 1, cp: 100 + (i % 900), hp: 40 + (i % 60), ...o });
const mons = (n, from) => Array.from({ length: n }, (_, i) => mon((from || 0) + i));
const USER = { uid: 'u1', email: 'owner@example.invalid', displayName: '', providerData: [{ providerId: 'password', uid: 'owner@example.invalid' }] };

// One device: its own storage and app, a shared fake server.
function makeDevice(env, name, opts) {
  const store = (opts && opts.store) || {};
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const handlers = {};
  const document = { hidden: false, addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); } };
  const firebase = { firestore: { FieldValue: env.fs.FieldValue } };
  const Sim = factory(firebase, localStorage, document, { dispatchEvent() {} }, env.Date, env.setTimeout, env.clearTimeout,
    s => Buffer.from(s, 'binary').toString('base64'), s => Buffer.from(s, 'base64').toString('binary'));
  class App extends Sim {
    constructor() {
      super();
      this.name = name; this.tabs = [];
      this.db = env.fs.api; this.auth = {};
      this.state = { ...this.schemaDefaults(false), cloudUser: null, syncStatus: '', snapshots: [], snapshotError: '', snapshotBusy: false, carryPrompt: null, authError: '', authNotice: '',
        authPassword: '', authBusy: false, authOfferBackup: false, restorePending: null, csvNotice: '', backupError: '', saveBlock: null, loadWarn: null, ...(opts && opts.state) };
      this._localRestoreDone = true; this.noteLocalSave = () => {};
    }
    setState(u, cb) {
      const patch = typeof u === 'function' ? u(this.state) : u;
      this.state = { ...this.state, ...patch };
      this.componentDidUpdate({});
      if (cb) cb();
    }
    persistSecretsIfChanged() {} authSettled() {} linkPendingCredential() {} normalizeCandyInventory(v) { return v; }
    goToTab(k) { this.tabs.push(k); }
  }
  const app = new App();
  env.countOf = d => { try { return app.rosterCountIn(d); } catch (e) { return -1; } };
  return {
    app, localStorage, store, document, handlers,
    signIn: async () => { app.onAuthChange(USER); await tick(); await tick(); },
    hide() { document.hidden = true; (handlers.visibilitychange || []).forEach(f => f()); },
    show() { document.hidden = false; (handlers.visibilitychange || []).forEach(f => f()); }
  };
}
// A cloud document as a device writes it.
function cloudDoc(env, roster, extra) {
  const d = makeDevice(env, 'seed', { state: { roster, ...(extra || {}) } });
  const blob = d.app.buildCloudBlob();
  return { ...blob, updatedAt: env.clock.now - 3600000 };
}
const PATH = 'scoutUsers/u1';
function fresh(remoteN, extra) {
  const env = makeEnv();
  if (remoteN !== null) env.fs.store.set(PATH, cloudDoc(env, mons(remoteN), { stardustBalance: 123456, ...(extra || {}) }));
  return env;
}
// Did any write take the cloud roster from some Pokemon to none?
const wiped = (env, from) => { let prev = from; for (const w of env.fs.writes.filter(x => x.path === PATH)) { if (prev > 0 && w.count === 0) return true; prev = w.count; } return false; };
const serverCount = env => (env.fs.store.get(PATH) ? env.countOf(env.fs.store.get(PATH)) : 0);
const report = (id, reproduced, what) => console.log((reproduced ? 'REPRODUCED     ' : 'not reproduced ') + id + '  ' + what);
const count = a => a.state.roster.length + a.state.addedPokemon.length;



const evA = { id: 'ev-a', title: 'Community Day', date: '2026-12-20', species: ['Mew'] };
const evB = { id: 'ev-b', title: 'Raid Hour', date: '2026-12-21', species: ['Latios'] };
const evC = { id: 'ev-c', title: 'Spotlight', date: '2026-12-22', species: [] };
const readKey = (env, k) => makeDevice(env, 'reader').app.unpackCloudBlob(env.fs.store.get(PATH))[k];
const ids = l => (l || []).map(x => x.id);
// The write that fails like a lost connection: nothing reaches the server.
function goOffline(env) { const real = env.fs.api.collection; env.fs.api.collection = c => { const col = real(c); const doc = col.doc; return { ...col, doc: id => { const d = doc(id); return { ...d, set: async () => { throw new Error('unavailable'); } }; } }; }; return () => { env.fs.api.collection = real; }; }

(async () => {
  try {
    ok('the source has the cloud-sync methods under test', ['pushCloud', 'applyRemote', 'flushLocalSave'].every(n => member(n)));
    // R1
    {
      const env = fresh(3, { events: [evA] }); const store = {};
      const d1 = makeDevice(env, 'D1', { store }); await d1.signIn(); await env.advance(3000);
      eq('R1 start: the cloud and the device hold event A', [ids(d1.app.state.events), ids(readKey(env, 'events'))], [['ev-a'], ['ev-a']]);
      const back = goOffline(env);
      d1.app.setState({ events: [...d1.app.state.events, evB] });
      await env.advance(20000);
      ok('R1 the offline write did not reach the cloud', ids(readKey(env, 'events')).join() === 'ev-a');
      // the app is closed and opened again before the connection returns
      d1.handlers.visibilitychange = [];
      const d2 = makeDevice(env, 'D2', { store });
      back();
      await d2.signIn(); await env.advance(5000);
      eq('R1 after the restart both events are on screen', ids(d2.app.state.events).sort(), ['ev-a', 'ev-b']);
      eq('R1 and both are in the cloud', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-b']);
      // the other device's event added in the meantime is kept as well
      env.fs.store.get(PATH).events = [evA, evC];
    }
    // R1b: the other device added an event meanwhile
    {
      const env = fresh(3, { events: [evA] }); const store = {};
      const d1 = makeDevice(env, 'D1', { store }); await d1.signIn(); await env.advance(3000);
      const back = goOffline(env);
      d1.app.setState({ events: [...d1.app.state.events, evB] });
      await env.advance(20000); back();
      const doc = env.fs.store.get(PATH); const o = makeDevice(env, 'O').app.unpackCloudBlob(doc);
      const other = makeDevice(env, 'other', { state: { roster: mons(3), events: [evA, evC] } });
      env.fs.store.set(PATH, { ...other.app.buildCloudBlob(), updatedAt: env.clock.now });
      const d2 = makeDevice(env, 'D2', { store }); await d2.signIn(); await env.advance(5000);
      eq('R1b the offline event and the other device\'s event are both kept', ids(d2.app.state.events).sort(), ['ev-a', 'ev-b', 'ev-c']);
      eq('R1b the cloud holds all three', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-b', 'ev-c']);
    }
    // R2
    {
      const env = fresh(3, { events: [evA], stardustBalance: 111 }); const store = {};
      const d1 = makeDevice(env, 'D1', { store }); await d1.signIn(); await env.advance(3000);
      const back = goOffline(env);
      d1.app.setState({ savedTeams: [{ id: 't1', name: 'Mine', members: [] }] });
      await env.advance(20000); back();
      const cur = env.fs.store.get(PATH); cur.stardustBalance = 999;   // the other device changed a different key meanwhile
      const d2 = makeDevice(env, 'D2', { store }); await d2.signIn(); await env.advance(5000);
      eq('R2 the team added offline survives the restart', ids(d2.app.state.savedTeams), ['t1']);
      eq('R2 and reaches the cloud', ids(readKey(env, 'savedTeams')), ['t1']);
      eq('R2 a key not touched offline keeps the other device\'s newer value', readKey(env, 'stardustBalance'), 999);
    }
    // R3
    {
      const env = fresh(3, { events: [evA] }); const store = {};
      const d1 = makeDevice(env, 'D1', { store }); await d1.signIn(); await env.advance(3000);
      env.fs.store.get(PATH).events = [evA, evC];
      const d2 = makeDevice(env, 'D2', { store }); await d2.signIn(); await env.advance(5000);
      eq('R3 nothing unsent: the cloud copy is taken', ids(d2.app.state.events).sort(), ['ev-a', 'ev-c']);
    }
    // R4: hidden device
    {
      const env = fresh(3, { events: [evA] });
      const A = makeDevice(env, 'A'), B = makeDevice(env, 'B');
      await A.signIn(); await B.signIn(); await env.advance(3000);
      B.hide();
      A.app.setState({ events: [...A.app.state.events, evC] }); await env.advance(5000);
      eq('R4 setup: the cloud has event C', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-c']);
      B.app.setState({ events: [...B.app.state.events, evB] }); await env.advance(5000);
      // A hidden page holds stale lists: it must not write them over the other device's event C. Its edit waits for the next visible read.
      eq('R4 the cloud events are untouched while B is hidden', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-c']);
      B.show(); await env.advance(5000);
      eq('R4 shown: the cloud holds a, b and c', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-b', 'ev-c']);
      eq('R4 A still has event C', ids(A.app.state.events).includes('ev-c'), true);
    }
  } catch (e) { console.log('CRASH', e && e.stack || e); ok('no crash', false); }
  t.exit();
})();
