#!/usr/bin/env node
/**
 * test_sync_held_flush.js - shared lists held back while a page was hidden are written once it is shown, even when the page was shown
 * while the write that carried its other keys was still in flight. Real source members, a fake Firestore (never the real one).
 *   H1 hidden edit of events + another key, ack arrives AFTER the page is shown and a snapshot has landed: the merged lists still reach the cloud
 *   H2 hidden, ack arrives while still hidden: the status says the lists sync when shown, not "saved"
 * USAGE: node scripts/test_sync_held_flush.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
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

const tm = id => ({ id });
(async () => {
  try {
    // H1: a write in flight (slow ack) carries the stardust and holds the events; the page is shown, a snapshot lands, then the ack
    {
      const env = fresh(3, { events: [evA] });
      const A = makeDevice(env, 'A'), B = makeDevice(env, 'B');
      await A.signIn(); await B.signIn(); await env.advance(3000);
      let release = null; const real = env.fs.api;
      B.app.db = { collection: c => { const col = real.collection(c); const doc = col.doc; return { ...col, doc: id => { const d = doc(id); return { ...d, set: (data, o) => { if (B.slow && /scoutUsers\/u1$/.test(d.path)) return new Promise(res => { release = () => res(d.set(data, o)); }); return d.set(data, o); } }; } }; } };
      B.hide(); await env.advance(100);
      B.slow = true;
      B.app.setState({ events: [...B.app.state.events, evB], stardustBalance: 777 }); await env.advance(1500);
      A.app.setState({ events: [...A.app.state.events, evC] }); await env.advance(3000);
      B.show(); await env.advance(500);
      B.slow = false; if (release) release(); await env.advance(8000);
      eq('H1 the cloud holds events a, b and c', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-b', 'ev-c']);
      eq('H1 the other key was written', readKey(env, 'stardustBalance'), 777);
      eq('H1 B is not left dirty', B.app._dirtyUntilPush, false);
    }
    // H2: hidden the whole time: the status must not claim a plain save while the lists are held
    {
      const env = fresh(3, { events: [evA] });
      const B = makeDevice(env, 'B'); await B.signIn(); await env.advance(3000);
      B.hide(); await env.advance(100);
      B.app.setState({ events: [...B.app.state.events, evB], stardustBalance: 778 }); await env.advance(5000);
      ok('H2 status says the lists sync later, not "saved <time>"', /sync/.test(B.app.state.syncStatus) && !/^saved \d/.test(B.app.state.syncStatus), B.app.state.syncStatus);
      eq('H2 the held events are not in the cloud yet', ids(readKey(env, 'events')), ['ev-a']);
      B.show(); await env.advance(5000);
      eq('H2 shown: they are', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-b']);
    }
  } catch (e) { console.log('CRASH', e && e.stack || e); ok('no crash', false); }
  t.exit();
})();
