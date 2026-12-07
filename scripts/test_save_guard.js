#!/usr/bin/env node
/**
 * test_save_guard.js - the cloud save path against a stubbed Firestore and a fake clock. Real methods from the source, bound to a
 * small stand-in app: pushCloud, applyRemote, the listener, sign-in, the snapshot functions, CLEAR ROSTER, restore.
 * Nothing here touches Firebase, the network or a real clock.
 *
 * INCIDENT (2026-12-07): the cloud document of one account was overwritten with an empty roster (rosterJson "[]", addedPokemonJson
 * "[]", stardustBalance null) and no snapshot existed. Part 1 tries every path found that can push an empty roster while the
 * last-seen cloud copy held Pokemon, and prints REPRODUCED or "not reproduced" for each. Parts 2 and 3 check snapshots and guards.
 *
 *   P1  cloud copy read as "missing" from the SDK cache (offline / slow server), then any save
 *   P2  edit made before the first cloud copy arrives
 *   P3  sign-in on a device with an empty local roster
 *   P4  tab hidden then shown again (listener re-attached) while the cloud copy changed
 *   P5  cloud copy with a part that cannot be read
 *   P6  switching account on one device
 *   P7  sign-out and sign-in again
 *   P8  two tabs saving in turn
 *   P9  the mount-time roster reset (componentDidMount) racing the first cloud copy: read from the source order
 *   S1  the "before CLEAR ROSTER" snapshot holds the roster that was cleared
 *   S2  the periodic snapshot is taken again during a long session, after a save
 *   S3  a device clock that ran ahead does not hold snapshots back
 *   S4  a snapshot that cannot be written says so
 *   G*  the guard, the large-shrink snapshot, snapshots without keys, the load warning
 * USAGE: node scripts/test_save_guard.js        IMPORT_SRC=<path> runs it against another copy of the source (old-code proof).
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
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
const NAMES = ['SYNC_SCHEMA', 'dataFields', 'schemaDefaults', 'SYNC_KEYS', 'EMPTY_USER_DATA', 'mergeIvOverrides', 'sanitizeRoster', 'componentDidUpdate',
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
const NEW_PRESENT = typeof member('saveGuardCheck') === 'string';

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

(async () => {
  ok('the source has the cloud-sync methods under test', ['pushCloud', 'applyRemote', 'attachCloudListener', 'takeSnapshot'].every(n => member(n)));
  console.log(NEW_PRESENT ? 'source: save guard present' : 'source: OLD code, no save guard (guard checks below are expected to fail)');

  // ============================ PART 1: paths that can push an empty roster ====================================================
  // P1: the SDK reports a document it has not cached as missing (offline, or a server that is slow to answer), the app takes that for a
  // new account, and the next save of anything writes the whole blob, an empty roster included, with merge:true.
  {
    const env = fresh(100); env.fs.holdInitial = true;
    const dev = makeDevice(env, 'phone');
    await dev.signIn();
    env.fs.emitCacheMiss(PATH); await tick();
    dev.app.setState({ trainerLevel: 37 });                     // any edit
    await env.advance(2000);
    const w = wiped(env, 100);
    report('P1', w, 'cache-miss snapshot (offline / slow server), then an edit');
    ok('P1 no write took the cloud roster from 100 Pokemon to none', !w);
    eq('P1 the cloud copy still holds 100 Pokemon', serverCount(env), 100);
    env.fs.emit(PATH); await env.advance(1000);
    eq('P1 once the server answers, the device shows the 100', count(dev.app), 100);
  }
  // P2: an edit before the first cloud copy arrives
  {
    const env = fresh(100); env.fs.holdInitial = true;
    const dev = makeDevice(env, 'phone');
    await dev.signIn();
    dev.app.setState({ trainerLevel: 38, chatMessages: [{ role: 'user', text: 'hi' }] });
    await env.advance(3000);
    env.fs.emit(PATH); await tick(); await env.advance(3000);
    const w = wiped(env, 100);
    report('P2', w, 'edit made before the first cloud copy arrives');
    ok('P2 the cloud roster survived', !w && serverCount(env) === 100);
    eq('P2 the device shows the 100 Pokemon', count(dev.app), 100);
  }
  // P3: sign-in on a device with an empty local roster
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'new phone');
    await dev.signIn(); dev.app.setState({ trainerLevel: 39 }); await env.advance(3000);
    const w = wiped(env, 100);
    report('P3', w, 'sign-in on a device with an empty local roster');
    ok('P3 loaded the cloud roster and wrote nothing empty', !w && count(dev.app) === 100);
  }
  // P4: tab hidden, shown again; the cloud copy changed meanwhile
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'pwa');
    await dev.signIn();
    dev.hide();
    env.fs.store.set(PATH, cloudDoc(env, mons(120), { stardustBalance: 5 }));
    dev.show(); await tick(); await tick();
    dev.app.setState({ trainerLevel: 40 }); await env.advance(3000);
    const w = wiped(env, 100);
    report('P4', w, 'hidden then shown (listener re-attached) while the cloud copy changed');
    ok('P4 no empty write and the newer 120 loaded', !w && count(dev.app) === 120);
  }
  // P5: a part of the cloud copy that cannot be read
  {
    const env = fresh(100);
    env.fs.store.get(PATH).rosterJson = ['lz1:@@not-a-valid-payload@@'];
    const dev = makeDevice(env, 'phone');
    await dev.signIn(); dev.app.setState({ trainerLevel: 41 }); await env.advance(3000);
    const w = wiped(env, 100);
    report('P5', w, 'cloud copy with an unreadable roster part');
    ok('P5 nothing written over the unreadable copy', !w && !env.fs.writes.some(x => x.path === PATH));
  }
  // P6: switching account on one device
  {
    const env = fresh(100);
    env.fs.store.set('scoutUsers/u2', cloudDoc(env, mons(30)));
    const dev = makeDevice(env, 'shared tablet');
    await dev.signIn();
    dev.app.onAuthChange({ ...USER, uid: 'u2' }); await tick(); await tick();
    dev.app.setState({ trainerLevel: 42 }); await env.advance(3000);
    report('P6', wiped(env, 100), 'switching account on one device');
    ok('P6 account 1 untouched after switching', !wiped(env, 100) && serverCount(env) === 100);
  }
  // P7: sign out, sign in again
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone');
    await dev.signIn();
    dev.app.onAuthChange(null); await tick();
    dev.app.setState({ trainerLevel: 43 }); await env.advance(3000);
    await dev.signIn(); dev.app.setState({ trainerLevel: 44 }); await env.advance(3000);
    const w = wiped(env, 100);
    report('P7', w, 'sign-out and sign-in again');
    ok('P7 cloud roster survived', !w && serverCount(env) === 100);
  }
  // P8: two tabs saving in turn
  {
    const env = fresh(100);
    const a = makeDevice(env, 'tab A'), b = makeDevice(env, 'tab B');
    await a.signIn(); await b.signIn();
    a.app.setState({ trainerLevel: 45 }); await env.advance(3000);
    b.app.setState({ trainerLevel: 46 }); await env.advance(3000);
    const w = wiped(env, 100);
    report('P8', w, 'two tabs writing in turn');
    ok('P8 cloud roster survived', !w && serverCount(env) === 100);
  }
  // P9: the mount-time reset of the roster runs before Firebase is started
  {
    const mount = member('componentDidMount') || '';
    const iAwait = mount.indexOf("await this.waitForGlobal('PokemonMechanics'");
    const iReset = mount.indexOf('this.setState({ roster: [], loaded: true, checklistDate');
    const iStart = mount.indexOf('startFirebase');
    ok('P9 componentDidMount resets the roster after waiting for mechanics, and starts Firebase after that', iAwait > 0 && iReset > iAwait && iStart > iReset, [iAwait, iReset, iStart]);
    report('P9', false, 'mount-time roster reset racing the first cloud copy (source order: Firebase starts after the reset)');
  }

  // ============================ PART 2: snapshots ===============================================================================
  // S1: "before CLEAR ROSTER" must hold the roster that was cleared
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    dev.app.confirmClearRoster(); await env.advance(3000);
    const clearSnap = env.fs.snapshots('u1').find(s => /CLEAR ROSTER/.test(s.reason));
    ok('S1 a "before CLEAR ROSTER" snapshot exists', !!clearSnap, env.fs.snapshots('u1').map(s => s.reason + ':' + s.pokemonCount));
    eq('S1 and it holds the 100 Pokemon that were cleared', clearSnap ? clearSnap.pokemonCount : null, 100);
    ok('S1 its data reads back as a roster of 100', !!clearSnap && env.countOf(clearSnap.data) === 100);
    report('S1', !clearSnap || clearSnap.pokemonCount !== 100 || env.countOf(clearSnap.data) !== 100, 'the snapshot taken before CLEAR ROSTER holds what was cleared');
  }
  // S2: the periodic snapshot over a long session: the app stays open for days, saves go out, snapshots follow
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'pwa'); await dev.signIn(); await env.advance(1000);
    const first = env.fs.snapshotIds('u1').length;
    for (let day = 1; day <= 3; day++) { await env.advance(26 * 3600 * 1000); dev.app.setState({ trainerLevel: 36 + day }); await env.advance(2000); }
    const total = env.fs.snapshotIds('u1').length;
    ok('S2 the first load took a periodic snapshot', first === 1, first);
    ok('S2 an open app takes another after a save once 6 hours have passed (3 days: at least 3 more)', total >= 4, total);
    report('S2', total < 4, 'periodic snapshot only at launch, never again in a long-running app');
  }
  // S3: a device clock that was ahead once
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone');
    dev.localStorage.setItem('scout.snapAt.u1', String(env.clock.now + 30 * 86400000));
    await dev.signIn(); await env.advance(1000);
    const n = env.fs.snapshotIds('u1').length;
    ok('S3 a stored snapshot time 30 days in the future does not block snapshots', n === 1, n);
    report('S3', n === 0, 'a snapshot clock in the future blocks every snapshot until it catches up');
  }
  // S4: a snapshot write that the server refuses
  {
    const env = fresh(100); env.fs.failSnapshotSets = true;
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    ok('S4 nothing was written', env.fs.snapshotIds('u1').length === 0);
    ok('S4 the failure is shown under AUTOMATIC SNAPSHOTS, not swallowed', /Snapshot not saved/.test(dev.app.state.snapshotError || ''), dev.app.state.snapshotError);
    report('S4', !/Snapshot not saved/.test(dev.app.state.snapshotError || ''), 'a refused snapshot write is silent ("No snapshots yet")');
  }
  // S5: snapshots never hold keys
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone', { state: { geminiKey: 'AIza-fake-key', geminiKeys: ['AIza-fake-key'], githubToken: 'ghp_fake', apiEndpoint: 'https://example.invalid' } });
    await dev.signIn(); await env.advance(1000);
    dev.app.setState({ trainerLevel: 37 }); await env.advance(2000);
    const text = env.fs.snapshots('u1').map(s => JSON.stringify(s)).join('');
    ok('S5 there are snapshots to look at', env.fs.snapshotIds('u1').length >= 1);
    ok('S5 no key, token or endpoint in any snapshot', !/AIza-fake-key|ghp_fake|example\.invalid|geminiKey|githubToken|apiEndpoint/.test(text));
    ok('S5 none in the cloud document either', !/AIza-fake-key|ghp_fake|example\.invalid/.test(JSON.stringify(env.fs.doc('u1'))));
  }

  // ============================ PART 3: the guards ==============================================================================
  // G1: an empty roster is not saved over a roster the cloud held; the device keeps what it has
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    const w0 = env.fs.writes.length;
    dev.app.setState({ roster: [], addedPokemon: [] });         // some path empties the roster in memory
    await env.advance(3000);
    ok('G1 the cloud roster is untouched', serverCount(env) === 100 && !wiped(env, 100));
    ok('G1 no roster write was sent', env.fs.writes.slice(w0).every(w => w.path !== PATH));
    ok('G1 the status says NOT SAVED: would erase 100 Pokemon', /^NOT SAVED: would erase 100 Pokemon/.test(dev.app.state.syncStatus), dev.app.state.syncStatus);
    ok('G1 the unsaved change is still pending, not dropped', dev.app._dirtyUntilPush === true);
    ok('G1 the guard did not touch the on-screen state and recorded why', count(dev.app) === 0 && !!dev.app.state.saveBlock && dev.app.state.saveBlock.kind === 'empty');
    dev.app.setState({ trainerLevel: 50 }); await env.advance(3000);
    ok('G1 a later edit does not carry the empty roster through', !wiped(env, 100) && serverCount(env) === 100);
    if (typeof dev.app.saveBlockLoadCloud === 'function') { dev.app.saveBlockLoadCloud(); await env.advance(3000); }
    ok('G1 LOAD CLOUD COPY puts the 100 back and the block is gone', count(dev.app) === 100 && !dev.app.state.saveBlock);
  }
  // G2: CLEAR ROSTER is the user's word and goes through
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    dev.app.confirmClearRoster(); await env.advance(3000);
    eq('G2 CLEAR ROSTER empties the cloud roster', serverCount(env), 0);
    ok('G2 and says saved, not NOT SAVED', /^(saved|loaded)/.test(dev.app.state.syncStatus), dev.app.state.syncStatus);
    ok('G2 a snapshot of the 100 is kept', env.fs.snapshots('u1').some(s => s.pokemonCount === 100));
    dev.app.setState({ trainerLevel: 51 }); await env.advance(3000);
    ok('G2 edits after a clear still save', /^(saved|loaded)/.test(dev.app.state.syncStatus), dev.app.state.syncStatus);
  }
  // G3: Restore (of a small and of an empty backup) goes through
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    dev.app.setState({ restorePending: { data: { roster: mons(10), addedPokemon: [] }, count: 10, filename: 'backup.json' } });
    dev.app.confirmRestore(); await env.advance(3000);
    eq('G3 a restore of 10 Pokemon over 100 is saved', serverCount(env), 10);
    const env2 = fresh(100);
    const d2 = makeDevice(env2, 'phone'); await d2.signIn(); await env2.advance(1000);
    d2.app.setState({ restorePending: { data: { roster: [], addedPokemon: [] }, count: 0, filename: 'empty.json' } });
    d2.app.confirmRestore(); await env2.advance(3000);
    eq('G3 a restore of an empty backup is also the user\'s word', serverCount(env2), 0);
  }
  // G4: a large shrink takes a snapshot of the cloud copy first, then saves; a small one does not
  {
    const env = fresh(200);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    dev.app.setState({ roster: mons(150) });                     // -50 of 200: more than max(25, 20% = 40)
    await env.advance(3000);
    const cut = env.fs.snapshots('u1').find(s => /before cutting 200 to 150/.test(s.reason));
    ok('G4 a snapshot was taken before the cut', !!cut, env.fs.snapshots('u1').map(s => s.reason));
    eq('G4 it holds the 200 Pokemon of the cloud copy', cut ? cut.pokemonCount : null, 200);
    ok('G4 its data reads back as 200', !!cut && env.countOf(cut.data) === 200);
    const wr = env.fs.writes.filter(x => x.path === PATH);
    const rw = wr.filter(w => w.keys.includes('rosterJson'));
    ok('G4 and the save followed it (cloud now 150)', serverCount(env) === 150 && !!cut && rw.length > 0 && rw[rw.length - 1].at >= Number(cut.id));
    const n1 = env.fs.snapshotIds('u1').length;
    dev.app.setState({ roster: mons(130) }); await env.advance(3000);
    eq('G4 a cut of 20 of 150 takes no extra snapshot', env.fs.snapshotIds('u1').length, n1);
    eq('G4 and is saved', serverCount(env), 130);
    const env2 = fresh(100);
    const d2 = makeDevice(env2, 'phone'); await d2.signIn(); await env2.advance(1000);
    const m0 = env2.fs.snapshotIds('u1').length;
    d2.app.setState({ roster: mons(75) }); await env2.advance(3000);   // 25 off 100: not more than max(25, 20)
    eq('G4 a cut of exactly 25 of 100 takes no extra snapshot', env2.fs.snapshotIds('u1').length, m0);
    d2.app.setState({ roster: mons(49) }); await env2.advance(3000);   // 26 off 75: more than 25
    ok('G4 a cut of 26 of 75 does', env2.fs.snapshotIds('u1').length === m0 + 1, env2.fs.snapshotIds('u1').length - m0);
  }
  // G5: when the safety snapshot cannot be taken the save is held, with the reason, and SAVE ANYWAY is the user's word
  {
    const env = fresh(200);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    env.fs.failSnapshotSets = true;
    dev.app.setState({ roster: mons(100) }); await env.advance(3000);
    ok('G5 nothing was written', serverCount(env) === 200);
    ok('G5 status says NOT SAVED', /^NOT SAVED: would erase 100 Pokemon/.test(dev.app.state.syncStatus), dev.app.state.syncStatus);
    if (typeof dev.app.saveBlockForce === 'function') { dev.app.saveBlockForce(); await env.advance(3000); }
    eq('G5 SAVE ANYWAY writes it', serverCount(env), 100);
  }
  // G6: the load warning
  {
    const env = fresh(1308);
    const dev = makeDevice(env, 'phone'); await dev.signIn(); await env.advance(1000);
    eq('G6 the device remembers the count', dev.localStorage.getItem('scout.lkgCount.u1'), '1308');
    ok('G6 no warning on a normal load', !dev.app.state.loadWarn);
    const env2 = makeEnv();
    env2.fs.store.set(PATH, cloudDoc(env2, [], { stardustBalance: null }));
    const d2 = makeDevice(env2, 'phone'); d2.localStorage.setItem('scout.lkgCount.u1', '1308');
    await d2.signIn(); await env2.advance(1000);
    ok('G6 a load of 0 where 1308 was known shows the banner', !!d2.app.state.loadWarn && d2.app.state.loadWarn.was === 1308, d2.app.state.loadWarn);
    ok('G6 the load wrote no roster to the cloud', env2.fs.writes.filter(w => w.path === PATH && w.keys.includes('rosterJson')).length === 0);
    ok('G6 the remembered count was not lowered', d2.localStorage.getItem('scout.lkgCount.u1') === '1308');
    ok('G6 only a count is remembered (no Pokemon data in this device\'s storage)', !/Mon/.test(Object.values(d2.store).join('')));
    ok('G6 no snapshot of the empty roster was taken', env2.fs.snapshotIds('u1').length === 0);
    d2.app.setState({ snapshots: [{ id: '1796644800000', reason: 'periodic', createdAt: 1796644800000, pokemonCount: 1308 }] });
    env2.fs.store.set('scoutUsers/u1/snapshots/1796644800000', { reason: 'periodic', createdAt: 1796644800000, pokemonCount: 1308, data: cloudDoc(env2, mons(1308)) });
    if (typeof d2.app.loadWarnRestore === 'function') d2.app.loadWarnRestore();
    await tick(); await tick();
    ok('G6 RESTORE LATEST SNAPSHOT opens the existing confirmation with 1308', !!d2.app.state.restorePending && d2.app.state.restorePending.count === 1308, d2.app.state.restorePending && d2.app.state.restorePending.count);
    ok('G6 and has applied nothing', count(d2.app) === 0 && serverCount(env2) === 0);
    ok('G6 it took the person to the backup and restore screen', d2.app.tabs.includes('home'));
    const env3 = fresh(1290);
    const d3 = makeDevice(env3, 'phone'); d3.localStorage.setItem('scout.lkgCount.u1', '1308');
    await d3.signIn(); await env3.advance(1000);
    ok('G6 a drop of 18 of 1308 does not warn', !d3.app.state.loadWarn);
  }
  // G7: periodic snapshots follow a save, at most once per 6 hours, and only with Pokemon
  {
    const env = fresh(100);
    const dev = makeDevice(env, 'pwa'); await dev.signIn(); await env.advance(1000);
    const n0 = env.fs.snapshotIds('u1').length;
    for (let i = 0; i < 5; i++) { dev.app.setState({ trainerLevel: 40 + i }); await env.advance(5 * 60 * 1000); }
    eq('G7 five saves within 6 hours add no snapshot', env.fs.snapshotIds('u1').length, n0);
    await env.advance(6 * 3600 * 1000); dev.app.setState({ trainerLevel: 60 }); await env.advance(3000);
    eq('G7 the first save after 6 hours adds one', env.fs.snapshotIds('u1').length, n0 + 1);
    const empty = fresh(null);
    const d2 = makeDevice(empty, 'phone'); await d2.signIn(); await empty.advance(1000);
    d2.app.setState({ trainerLevel: 41 }); await empty.advance(3000);
    eq('G7 an account with no Pokemon takes no snapshot', empty.fs.snapshotIds('u1').length, 0);
  }

  t.exit();
})().catch(e => { console.log('FAIL harness threw:', e && e.stack || e); process.exit(1); });
