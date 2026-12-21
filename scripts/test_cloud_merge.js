#!/usr/bin/env node
/**
 * test_cloud_merge.js - two devices on one account no longer overwrite each other's changes. Real pushCloud / applyRemote from the source,
 * two stand-in devices and a fake Firestore (never the real one). Before: a save replaced the whole cloud document, so the last device to
 * write won everything: an event added on one phone vanished when another phone, which had been away, saved something else.
 *   C1 a device writes only the keys it changed: the other device's event survives a save of saved teams
 *   C2 both devices add an event while apart: both are kept, on both devices, and the cloud copy holds both
 *   C3 a deletion on one device is not undone by the other device's older copy   C4 mergeSyncList rules (added / removed / changed / capped)
 *   C5 Sync now still writes everything   C6 the roster is still last writer wins (nothing is merged there)
 * USAGE: node scripts/test_cloud_merge.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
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
  'confirmClearRoster', 'confirmRestore', 'SYNCED_STATE_KEYS', 'RESTORE_EXCLUDED_KEYS',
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
  const store = {};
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
      this._localRestoreDone = true;
    }
    setState(u, cb) {
      const patch = typeof u === 'function' ? u(this.state) : u;
      this.state = { ...this.state, ...patch };
      this.componentDidUpdate({});
      if (cb) cb();
    }
    queueLocalSave() {} persistSecretsIfChanged() {} authSettled() {} linkPendingCredential() {} normalizeCandyInventory(v) { return v; }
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
const ev1 = { id: 'ev-1', title: 'Old one', date: '2026-12-10', species: [] };
const team = { id: 'tm-1', name: 'Great team', members: [{ name: 'A', idx: 1 }], wins: 0, losses: 0 };
const readKey = (env, k) => makeDevice(env, 'reader').app.unpackCloudBlob(env.fs.store.get(PATH))[k];
const ids = l => (l || []).map(x => x.id);

(async () => {
  try {
    ok('the source has the cloud-sync methods under test', ['pushCloud', 'applyRemote'].every(n => member(n)));
    // C1: B is away (hidden: its listener is off) while A adds an event; B then saves something else.
    {
      const env = fresh(5); const A = makeDevice(env, 'A'), B = makeDevice(env, 'B');
      await A.signIn(); await B.signIn();
      B.hide();
      A.app.setState({ events: [evA] }); await env.advance(2500);
      eq('C1 A\'s event reached the cloud', ids(readKey(env, 'events')), ['ev-a']);
      B.app.setState({ savedTeams: [team] }); await env.advance(2500);
      eq('C1 after B saves its team, A\'s event is still in the cloud', ids(readKey(env, 'events')), ['ev-a']);
      eq('C1 hidden B holds its team back (a shared list is not written from stale state)', ids(readKey(env, 'savedTeams')), []);
      eq('C1 and the cloud events are still only A\'s', ids(readKey(env, 'events')), ['ev-a']);
      B.show(); await env.advance(2500);
      eq('C1 shown, B\'s team reaches the cloud', ids(readKey(env, 'savedTeams')), ['tm-1']);
      eq('C1 B shows A\'s event once it is back', ids(B.app.state.events), ['ev-a']);
      eq('C1 A got B\'s team', ids(A.app.state.savedTeams), ['tm-1']);
    }
    // C2: both add an event while apart.
    {
      const env = fresh(5); const A = makeDevice(env, 'A'), B = makeDevice(env, 'B');
      await A.signIn(); await B.signIn();
      B.hide();
      A.app.setState({ events: [evA] }); await env.advance(2500);
      B.app.setState({ events: [evB] });                     // saved 1.2 s later; the cloud copy arrives first
      B.show(); await env.advance(4000);
      eq('C2 B holds both events', ids(B.app.state.events).sort(), ['ev-a', 'ev-b']);
      eq('C2 the cloud copy holds both', ids(readKey(env, 'events')).sort(), ['ev-a', 'ev-b']);
      eq('C2 A holds both', ids(A.app.state.events).sort(), ['ev-a', 'ev-b']);
    }
    // C3: A deletes an event; B, with the old copy, adds another: the deleted one stays deleted.
    {
      const env = fresh(5, { events: [ev1] }); const A = makeDevice(env, 'A'), B = makeDevice(env, 'B');
      await A.signIn(); await B.signIn();
      eq('C3 both start with the event', [ids(A.app.state.events), ids(B.app.state.events)], [['ev-1'], ['ev-1']]);
      B.hide();
      A.app.setState({ events: [] }); await env.advance(2500);
      B.app.setState({ events: [ev1, evB] });
      B.show(); await env.advance(4000);
      eq('C3 the deleted event is not brought back', ids(readKey(env, 'events')), ['ev-b']);
      eq('C3 both devices agree', [ids(A.app.state.events), ids(B.app.state.events)], [['ev-b'], ['ev-b']]);
    }
    // C4: the merge rules
    {
      const env = fresh(1); const D = makeDevice(env, 'D').app;
      const m = (k, b, l, r) => (typeof D.mergeSyncList === 'function' ? D.mergeSyncList(k, b, l, r) : null);
      eq('C4 added on both sides: both kept', ids(m('events', [], [evA], [evB])).sort(), ['ev-a', 'ev-b']);
      eq('C4 removed there, untouched here: removed', ids(m('events', [ev1], [ev1], [])), []);
      eq('C4 removed here, untouched there: removed', ids(m('events', [ev1], [], [ev1])), []);
      eq('C4 removed there but changed here: kept', m('events', [ev1], [{ ...ev1, title: 'X' }], []), [{ ...ev1, title: 'X' }]);
      eq('C4 changed there, untouched here: theirs', m('savedTeams', [team], [team], [{ ...team, wins: 2 }]).map(x => x.wins), [2]);
      eq('C4 changed here, untouched there: ours', m('savedTeams', [team], [{ ...team, losses: 3 }], [team]).map(x => x.losses), [3]);
      eq('C4 changed on both: the newer wins', m('maxBattles', [{ id: 'b', at: 1, v: 0 }], [{ id: 'b', at: 5, v: 1 }], [{ id: 'b', at: 9, v: 2 }]).map(x => x.v), [2]);
      eq('C4 history stays newest first', (m('history', [], [{ date: '2026-12-02' }], [{ date: '2026-12-03' }, { date: '2026-12-01' }]) || []).map(x => x.date), ['2026-12-03', '2026-12-02', '2026-12-01']);
      const many = n => Array.from({ length: n }, (_, i) => ({ role: 'user', content: 'm' + i }));
      eq('C4 chat is capped at 60', (m('chatMessages', [], many(40), many(80).slice(40)) || []).length, 60);
      eq('C4 the same message twice is kept twice', (m('chatMessages', [], [{ role: 'user', content: 'hi' }, { role: 'user', content: 'hi' }], []) || []).length, 2);
    }
    // C5: Sync now writes everything
    {
      const env = fresh(5); const A = makeDevice(env, 'A');
      await A.signIn();
      A.app.setState({ trainerLevel: 41 }); await env.advance(2500);
      const last = () => env.fs.writes.filter(w => w.path === PATH).slice(-1)[0].keys;
      eq('C5 an ordinary save leaves the roster out', last().includes('rosterJson'), false);
      A.app.syncNow(); await env.advance(2500);
      eq('C5 Sync now writes the roster too', last().includes('rosterJson'), true);
      eq('C5 and the cloud roster is intact', serverCount(env), 5);
    }
    // C6: the roster is still last writer wins
    {
      const env = fresh(5); const A = makeDevice(env, 'A'), B = makeDevice(env, 'B');
      await A.signIn(); await B.signIn();
      B.hide();
      A.app.setState({ roster: mons(6) }); await env.advance(2500);
      B.app.setState({ roster: mons(7) }); await env.advance(2500);
      B.show(); await env.advance(2500);
      eq('C6 both changed the roster: the later save is kept, as before', serverCount(env), 7);
    }
    // C7: a roster carried in from this device (applied with local:true) is not what the cloud holds: it must still be written in full
    {
      const env = fresh(null); const A = makeDevice(env, 'A');
      await A.signIn();
      const blob = makeDevice(env, 'seed', { state: { roster: mons(4) } }).app.buildCloudBlob();
      A.app._hydrated = false; A.app._dirtyUntilPush = true;   // as in carryUpload: the account has not been read yet
      A.app.applyRemote(blob, { local: true }); await env.advance(3000);
      eq('C7 the carried roster is on the screen', A.app.state.roster.length, 4);
      eq('C7 and in the cloud (not skipped as "unchanged")', serverCount(env), 4);
    }
  } catch (e) { ok('the checks ran without error', false, e.stack || e.message); }
  t.exit();
})();
