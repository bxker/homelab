// Stands in for the Claude artifact runtime (claude.use) so the app's own files run
// unchanged on the homelab. Implements only what the app calls: db (documents, queries
// with where/onSnapshot/docChanges), user (no identity: each person taps "This is me"),
// assets (photo uploads) and downloads.
'use strict';
(() => {
  const cache = new Map();          // path -> data
  const listeners = new Set();      // { kind, path, filters, prev, next }
  let ready = null;
  const WRITE = { 'X-Eavesfold': '1' }; // server.js refuses writes without it (cross-site protection)
  const parent = p => p.split('/').slice(0, -1).join('/');
  const snapDoc = (path, data, pending) => ({ id: path.split('/').pop(), exists: data != null, data: () => data == null ? undefined : data, metadata: { fromCache: false, hasPendingWrites: !!pending } });
  const OPS = { '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, in: (a, b) => b.includes(a), 'not-in': (a, b) => !b.includes(a), 'array-contains': (a, b) => Array.isArray(a) && a.includes(b) };
  const matches = (l, path) => { const d = cache.get(path); return parent(path) === l.path && d != null && l.filters.every(([f, op, v]) => OPS[op] && OPS[op](d[f], v)); };
  function fire(l, pending) {
    if (l.kind === 'doc') { l.next(snapDoc(l.path, cache.get(l.path) ?? null, pending)); return; }
    const now = new Map(); for (const p of cache.keys()) if (matches(l, p)) now.set(p, cache.get(p));
    const changes = [];
    for (const [p, d] of now) { const was = l.prev.get(p); if (!l.prev.has(p)) changes.push({ type: 'added', doc: snapDoc(p, d, pending) }); else if (was !== d) changes.push({ type: 'modified', doc: snapDoc(p, d, pending) }); }
    for (const [p, d] of l.prev) if (!now.has(p)) changes.push({ type: 'removed', doc: snapDoc(p, d) });
    if (!changes.length && l.started) return;
    l.prev = now; l.started = true;
    const docs = [...now].sort(([a], [b]) => a < b ? -1 : 1).map(([p, d]) => snapDoc(p, d, pending));
    l.next({ docs, size: docs.length, empty: !docs.length, docChanges: () => changes.map((c, i) => ({ ...c, oldIndex: -1, newIndex: i })), metadata: { fromCache: false, hasPendingWrites: !!pending } });
  }
  const touch = (path, pending) => { for (const l of listeners) if (l.kind === 'doc' ? l.path === path : parent(path) === l.path) fire(l, pending); };
  async function load() {
    const r = await fetch('/api/db/all', { cache: 'no-store' }); if (!r.ok) throw { code: 'unavailable', message: 'load failed' };
    const j = await r.json(); const seen = new Set(Object.keys(j.docs));
    for (const p of [...cache.keys()]) if (!seen.has(p)) cache.delete(p);
    for (const [p, d] of Object.entries(j.docs)) cache.set(p, Object.freeze(d));
    for (const l of listeners) fire(l);
  }
  function start() {
    if (ready) return ready;
    ready = load();
    const es = new EventSource('/api/db/events'); let dropped = false;
    es.onmessage = e => { try { const m = JSON.parse(e.data); if (m.data == null) cache.delete(m.path); else cache.set(m.path, Object.freeze(m.data)); touch(m.path); } catch (err) { } };
    es.onerror = () => { dropped = true; };
    es.onopen = () => { if (dropped) { dropped = false; load().catch(() => { }); } };
    return ready;
  }
  const fail = async r => { let j = {}; try { j = await r.json(); } catch (e) { } throw { code: j.code || 'unavailable', message: j.message || 'HTTP ' + r.status }; };
  function docRef(path) {
    return {
      id: path.split('/').pop(), path,
      async get() { await start(); return snapDoc(path, cache.get(path) ?? null); },
      async set(data) { const d = Object.freeze(JSON.parse(JSON.stringify(data))); cache.set(path, d); touch(path, true); const r = await fetch('/api/db/doc?path=' + encodeURIComponent(path), { method: 'PUT', headers: { 'Content-Type': 'application/json', ...WRITE }, body: JSON.stringify(d) }); if (!r.ok) return fail(r); },
      async update(data) { const cur = cache.get(path); if (!cur) throw { code: 'invalid_argument', message: 'no such document' }; return this.set({ ...cur, ...data }); },
      async delete() { cache.delete(path); touch(path, true); const r = await fetch('/api/db/doc?path=' + encodeURIComponent(path), { method: 'DELETE', headers: WRITE }); if (!r.ok) return fail(r); },
      onSnapshot(next, error) { const l = { kind: 'doc', path, filters: [], prev: new Map(), next }; listeners.add(l); start().then(() => fire(l), e => error && error(e)); return () => listeners.delete(l); },
      collection: sub => query(path + '/' + sub, [])
    };
  }
  function query(path, filters) {
    return {
      path,
      where: (f, op, v) => query(path, [...filters, [f, op, v]]),
      orderBy: () => query(path, filters), limit: () => query(path, filters),
      doc: id => docRef(path + '/' + (id || Math.random().toString(36).slice(2) + Date.now().toString(36))),
      async add(data) { const d = docRef(path + '/' + Math.random().toString(36).slice(2) + Date.now().toString(36)); await d.set(data); return d; },
      async get() { await start(); const l = { kind: 'col', path, filters, prev: new Map(), next: s => (l.out = s) }; fire(l); return l.out; },
      onSnapshot(next, error) { const l = { kind: 'col', path, filters, prev: new Map(), next }; listeners.add(l); start().then(() => fire(l), e => error && error(e)); return () => listeners.delete(l); }
    };
  }
  const db = Object.freeze({ doc: docRef, collection: p => query(p, []) });
  const user = Object.freeze({ id: async () => null, me: async () => ({ id: null, name: '', email: null, isOwner: false, canEdit: true, avatarUrl: '', color: '#888' }), isOwner: async () => false, canEdit: async () => true, can: async () => null, profiles: async ids => Object.fromEntries([].concat(ids).map(id => [id, { id, name: '', avatarUrl: '', color: '#888', email: null, isMe: false, guest: false, roles: null }])) });
  const assets = Object.freeze({ async upload(blob, o = {}) { const r = await fetch('/api/assets', { method: 'POST', headers: { 'Content-Type': o.type || blob.type || 'application/octet-stream', ...WRITE }, body: blob }); if (!r.ok) return fail(r); return r.json(); } });
  const downloads = Object.freeze({ async save({ filename, data }) { const b = data instanceof Blob ? data : new Blob([data]); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename || 'download'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); } });
  const caps = { db, user, assets, downloads };
  window.claude = Object.freeze({ use: name => Promise.resolve(caps[name] || null) });
})();
