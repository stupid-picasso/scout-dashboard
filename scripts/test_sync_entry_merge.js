#!/usr/bin/env node
/**
 * test_sync_entry_merge.js - two devices editing different entries of the same synced value no longer lose each other's edits (ivOverrides,
 * candy, bag items, removed / queued ids, Pokemon rows ...). Real source members, two stand-in devices and a fake Firestore (never the real one).
 *   E1 B's write is refused while A saves another Pokemon; B reconnects: both edits survive      E2 every keyed value, B hidden meanwhile
 *   E3 a removal on one device is not undone by the other     E4 two fields of one entry      E5 offline edits survive an app restart
 *   E6 offline: nothing is queued; back online the cloud copy is read, merged, then written    E7 an older, unpacked cloud copy still loads
 *   E8 a different CSV loaded on one device: the other's edits to old row numbers do not land on the new rows
 * USAGE: node scripts/test_sync_entry_merge.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const t = checker();
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);
const eq = (name, got, want) => t.eq(name, canon(got), canon(want));
const SRC = readSrc();
const NAMES = ['mergeSyncList', 'mergeRemoteWhileDirty', 'syncEntries', 'syncDelta', 'syncBaseFrom', 'dropRenumbered', 'readBeforeWrite', 'changedSyncKeys', 'syncItemKey',
  'SYNC_MERGE_KEYS', 'cleanElements', 'SYNC_SCHEMA', 'dataFields', 'schemaDefaults', 'SYNC_KEYS', 'mergeIvOverrides', 'sanitizeRoster', 'componentDidUpdate', 'queueCloudPush',
  'pushCloud', 'applyRemote', 'buildCloudBlob', 'unpackCloudBlob', 'chunkString', 'lzPack', 'lzUnpack', 'packText', 'unpackText', 'PACKED_KEYS', 'attachCloudListener',
  'detachCloudListener', 'queueLocalSave', 'subscribeCloudDoc', 'bindCloudVisibility', 'onAuthChange', 'forgetAccount', 'cloudUserFrom', 'dropPlainCopy', 'rosterCountIn', 'localCopyKey',
  'secretScrubFields', 'scrubCloudSecrets', 'SECRET_CLOUD_FIELDS', 'tsMillis', 'snapClockKey', 'readSnapClock', 'cleanSnapshotIndex', 'flushLocalSave', 'syncMetaKey',
  'hashSig', 'writeSyncMeta', 'offlineOverrides', 'scheduleCloudRetry', 'pokemonCountOf', 'pokemonCountNow', 'noteRemoteCount', 'saveGuardCheck', 'blockSave', 'noteSaved'];

const tick = () => new Promise(r => setImmediate(r));
function makeEnv() {
  const env = { now: Date.UTC(2026, 11, 7, 12), timers: [], seq: 0, doc: null, sets: 0, listeners: [] };
  env.setTimeout = (fn, ms) => { const id = ++env.seq; env.timers.push({ id, at: env.now + (ms || 0), fn }); return id; };
  env.clearTimeout = id => { env.timers = env.timers.filter(x => x.id !== id); };
  env.advance = async ms => {
    const end = env.now + ms;
    for (;;) {
      for (let i = 0; i < 12; i++) await tick();
      const due = env.timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      env.timers = env.timers.filter(x => x !== due); env.now = Math.max(env.now, due.at); due.fn();
    }
    env.now = end;
  };
  return env;
}
const clone = o => JSON.parse(JSON.stringify(o));
const DEL = { __del: 1 }, TS = { __ts: 1 };
const snap = env => ({ exists: !!env.doc, data: () => clone(env.doc), metadata: { hasPendingWrites: false, fromCache: false } });
function device(env, store) {
  store = store || {};
  const d = { store, refuse: false, events: {} };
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
  const docRef = {
    get: async () => snap(env),
    set: async (data, o) => {
      env.sets++;
      if (d.refuse) throw new Error('unavailable');
      const next = o && o.merge ? { ...(env.doc || {}) } : {};
      Object.keys(data).forEach(k => { const v = data[k]; if (v && v.__del) delete next[k]; else next[k] = v && v.__ts ? env.now : clone(v); });
      env.doc = next; await tick(); env.listeners.slice().forEach(l => l(snap(env)));
    },
    onSnapshot: cb => { env.listeners.push(cb); Promise.resolve().then(() => { if (env.listeners.includes(cb)) cb(snap(env)); }); return () => { env.listeners = env.listeners.filter(x => x !== cb); }; }
  };
  app.db = { collection: () => ({ doc: () => docRef }) };
  app.state = { ...app.schemaDefaults(false), cloudUser: null, syncStatus: '', snapshots: [] };
  app._localRestoreDone = true;
  d.signIn = async () => { app.onAuthChange({ uid: 'u1', providerData: [] }); await env.advance(3000); };
  d.hide = () => { document.hidden = true; d.events.visibilitychange(); };
  d.show = async () => { document.hidden = false; d.events.visibilitychange(); await env.advance(5000); };
  d.set = async patch => { app.setState(patch); await env.advance(5000); };
  return d;
}
const mon = (i, name) => ({ idx: i, name: name || 'Mon' + i, dex: i, cp: 100 + i });
const roster = () => [1, 2, 3, 4, 5].map(i => mon(i));
async function seeded(extra) {
  const env = makeEnv(), s = device(env);
  env.doc = { ...s.app.buildCloudBlob(), ...(() => { Object.assign(s.app.state, { roster: roster() }, extra || {}); return s.app.buildCloudBlob(); })(), updatedAt: env.now };
  return env;
}
const cloud = env => device(env).app.unpackCloudBlob(env.doc);
async function pair(extra) { const env = await seeded(extra), A = device(env), B = device(env); await A.signIn(); await B.signIn(); return { env, A, B }; }
const keys = o => Object.keys(o || {}).sort();

(async () => {
  try {
    { // E1: the reported loss
      const { env, A, B } = await pair();
      B.app.detachCloudListener(); B.refuse = true;
      await B.set({ ivOverrides: { 2: { lucky: true } } });
      await A.set({ ivOverrides: { 1: { shiny: true } } });
      B.refuse = false; B.app.attachCloudListener(); await env.advance(8000);
      eq('E1 the cloud holds both edits', cloud(env).ivOverrides, { 1: { shiny: true }, 2: { lucky: true } });
      eq('E1 A still shows its own edit', A.app.state.ivOverrides[1], { shiny: true });
      eq('E1 B shows both', keys(B.app.state.ivOverrides), ['1', '2']);
    }
    { // E2 + E3
      const start = { ivOverrides: { 5: { shiny: true, ivMeasured: true } }, candyInventory: { abra: { candy: 1 }, zubat: { candy: 9 } }, removedIds: [4], transferQueue: [3], addedPokemon: [mon('new-1')] };
      const { env, A, B } = await pair(start);
      B.hide();
      await A.set({ ivOverrides: {}, candyInventory: { abra: { candy: 2 } }, removedIds: [], transferQueue: [3, 1], completedIds: [1], eliteTmDone: [1], checklistDone: { a: true },
        resources: { ...A.app.state.resources, rareCandy: 7 }, megaEvolvedHistory: { beedrill: { x: true } }, typeTable: { a: 1 }, triageKeep: { s1: true },
        addedPokemon: [mon('new-1'), mon('new-a')], roster: A.app.state.roster.map(p => (p.idx === 1 ? { ...p, cp: 999 } : p)) });
      await B.set({ ivOverrides: { ...B.app.state.ivOverrides, 2: { lucky: true } }, candyInventory: { ...B.app.state.candyInventory, pidgey: { candy: 3 } }, removedIds: [4, 2], transferQueue: [3, 2],
        completedIds: [2], eliteTmDone: [2], checklistDone: { b: true }, resources: { ...B.app.state.resources, fastTM: 4 }, megaEvolvedHistory: { beedrill: { y: true } }, typeTable: { b: 2 },
        triageKeep: { s2: true }, addedPokemon: [mon('new-1'), mon('new-b')], roster: B.app.state.roster.map(p => (p.idx === 2 ? { ...p, cp: 888 } : p)) });
      await B.show();
      const c = cloud(env);
      eq('E3 the removed override stays removed', keys(c.ivOverrides), ['2']);
      eq('E3 the removed candy entry stays removed', keys(c.candyInventory), ['abra', 'pidgey']);
      eq('E2 candy changed on A only is A\'s', c.candyInventory.abra.candy, 2);
      eq('E3 the un-removed id stays un-removed', c.removedIds, [2]);
      eq('E2 transfer queue holds both', c.transferQueue.slice().sort(), [1, 2, 3]);
      eq('E2 completed and elite TM ids', [c.completedIds.slice().sort(), c.eliteTmDone.slice().sort()], [[1, 2], [1, 2]]);
      eq('E2 checklist, type table, keeps', [keys(c.checklistDone), keys(c.typeTable), keys(c.triageKeep)], [['a', 'b'], ['a', 'b'], ['s1', 's2']]);
      eq('E2 bag items', [c.resources.rareCandy, c.resources.fastTM], [7, 4]);
      eq('E2 nested mega history', keys(c.megaEvolvedHistory.beedrill), ['x', 'y']);
      eq('E2 added Pokemon', c.addedPokemon.map(p => p.idx).sort(), ['new-1', 'new-a', 'new-b']);
      eq('E2 roster rows merged by idx', [c.roster.length, c.roster[0].cp, c.roster[1].cp], [5, 999, 888]);
      eq('E2 A shows what the cloud holds', keys(A.app.state.ivOverrides), ['2']);
    }
    { // E4
      const { env, A, B } = await pair({ ivOverrides: { 1: { note: 'x' } } });
      B.hide();
      await A.set({ ivOverrides: { 1: { note: 'x', shiny: true } } });
      await B.set({ ivOverrides: { 1: { note: 'x', lucky: true } } });
      await B.show();
      eq('E4 both fields of one Pokemon are kept', cloud(env).ivOverrides[1], { note: 'x', shiny: true, lucky: true });
    }
    { // E5: offline, app closed, reopened
      const { env, A, B } = await pair({ ivOverrides: { 3: { shiny: true }, 4: { shiny: true } } });
      B.app.detachCloudListener(); B.refuse = true;
      await B.set({ ivOverrides: { 4: { shiny: true }, 2: { lucky: true } } });          // removes #3, marks #2
      await A.set({ ivOverrides: { 3: { shiny: true }, 4: { shiny: true }, 1: { shiny: true } } });
      env.listeners = [];
      const B2 = device(env, B.store); await B2.signIn(); await env.advance(5000);
      eq('E5 after the restart: A\'s edit, B\'s edit and B\'s removal', keys(cloud(env).ivOverrides), ['1', '2', '4']);
    }
    { // E6: really offline
      const { env, A, B } = await pair();
      B.navigator.onLine = false; env.listeners = env.listeners.slice(0, 1);             // B hears nothing while offline
      const before = env.sets;
      await B.set({ ivOverrides: { 2: { lucky: true } } });
      eq('E6 offline: no write is handed to the SDK', env.sets, before);
      await A.set({ ivOverrides: { 1: { shiny: true } } });
      B.navigator.onLine = true; if (B.events.online) B.events.online(); await env.advance(8000);
      eq('E6 back online: both edits in the cloud', keys(cloud(env).ivOverrides), ['1', '2']);
    }
    { // E7: a cloud copy from an older build: plain nested values, most keys missing
      const env = makeEnv(); env.doc = { roster: roster(), ivOverrides: { 1: { shiny: true } }, updatedAt: env.now };
      const B = device(env); await B.signIn();
      eq('E7 loads', [B.app.state.roster.length, keys(B.app.state.ivOverrides)], [5, ['1']]);
      B.hide(); await B.set({ ivOverrides: { 1: { shiny: true }, 2: { lucky: true } } }); await B.show();
      eq('E7 and takes a new edit', keys(cloud(env).ivOverrides), ['1', '2']);
    }
    { // E8: a different file on A renumbers the rows
      const { env, A, B } = await pair();
      B.hide();
      const other = [1, 2, 3, 4, 5].map(i => ({ ...mon(i, 'New' + i), dex: 100 + i }));
      await A.set({ roster: other });
      await B.set({ ivOverrides: { 2: { lucky: true } }, removedIds: [3], addedPokemon: [mon('new-b')] });
      await B.show();
      const c = cloud(env);
      eq('E8 the new file stands', c.roster.map(p => p.name), other.map(p => p.name));
      eq('E8 old row numbers do not land on the new rows', [keys(c.ivOverrides), c.removedIds], [[], []]);
      eq('E8 a Pokemon added by a scan is kept', c.addedPokemon.map(p => p.idx), ['new-b']);
    }
  } catch (e) { t.ok('the checks ran without error', false, e.stack || e.message); }
  t.exit();
})();
