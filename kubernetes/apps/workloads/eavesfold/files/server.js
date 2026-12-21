// Eavesfold Home server: static files, a JSON document store on the volume,
// live updates over Server-Sent Events, and photo uploads. No dependencies.
// No login: reached on the tailnet and the home LAN (see templates/network-policy.yaml).
// Since any web page a household member opens could send requests here, the server
// accepts only Host names it was given (or IP addresses), against DNS rebinding, and
// writes only with the X-Eavesfold header, which a cross-site page can't send
// without a CORS preflight that this server never approves.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { createPush } = require('./push.js');

const APP = process.env.APP_DIR || '/app';
const DATA = process.env.DATA_DIR || '/data';
const PORT = +(process.env.PORT || 8080);
const STORE = path.join(DATA, 'db.json');
const ASSETS = path.join(DATA, 'assets');
const MAX_DOC = 256 * 1024;
const MAX_STORE = 50 * 1024 * 1024;
const MAX_ASSET = 15 * 1024 * 1024;
const SEG = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const IMG = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
// Names the app is served under (EAVESFOLD_HOSTS, comma-separated); <name>.<tailnet>.ts.net
// and IP literals are accepted too. A rebinding attack always arrives with its own name.
const HOSTS = new Set(['localhost', ...String(process.env.EAVESFOLD_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)]);
const IMPORT = process.env.EAVESFOLD_IMPORT === '1';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

fs.mkdirSync(ASSETS, { recursive: true });

/* ---------- store: { path: { data, t } } in one JSON file, written atomically ---------- */
let docs = {};
try { docs = JSON.parse(fs.readFileSync(STORE, 'utf8')).docs || {}; } catch (e) { if (e.code !== 'ENOENT') { console.error('db.json unreadable, refusing to start so nothing is overwritten:', e.message); process.exit(1); } }
let size = Buffer.byteLength(JSON.stringify(docs));
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = STORE + '.tmp';
    const body = JSON.stringify({ v: 1, savedAt: new Date().toISOString(), docs });
    fs.writeFile(tmp, body, err => { if (err) return console.error('save failed', err); fs.rename(tmp, STORE, e2 => e2 && console.error('rename failed', e2)); });
  }, 200);
}
function flushSync() { if (!saveTimer) return; clearTimeout(saveTimer); fs.writeFileSync(STORE + '.tmp', JSON.stringify({ v: 1, savedAt: new Date().toISOString(), docs })); fs.renameSync(STORE + '.tmp', STORE); }
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { flushSync(); } catch (e) { console.error(e); } process.exit(0); });
/* ---------- web push (push.js): reminders and changes by others ---------- */
const push = createPush({
  dataDir: DATA,
  subject: process.env.EAVESFOLD_PUSH_SUBJECT || 'https://github.com/bxker/homelab',
  getItems: () => Object.entries(docs).filter(([k]) => k.startsWith('items/')).map(([k, v]) => ({ ...v.data, id: k.slice(6) })),
  getPeople: () => ((docs['home/settings'] || {}).data || {}).people || [],
});
function hostOk(header) {
  const h = String(header || '').toLowerCase();
  const name = h.startsWith('[') ? h.slice(1, h.indexOf(']')) : h.replace(/:\d+$/, '');
  if (HOSTS.has(name) || net.isIP(name)) return true;
  const m = /^([a-z0-9-]+)\.[a-z0-9-]+\.ts\.net$/.exec(name);
  return !!m && HOSTS.has(m[1]);
}
const contentType = req => String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
const validDoc = p => { const s = String(p || '').split('/'); return s.length >= 2 && s.length <= 16 && s.length % 2 === 0 && s.every(x => SEG.test(x) && x !== '.' && x !== '..'); };

/* ---------- live updates ---------- */
const clients = new Set();
function broadcast(p, data, t) { const msg = `data: ${JSON.stringify({ path: p, data, t })}\n\n`; for (const res of clients) res.write(msg); }
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();

/* ---------- helpers ---------- */
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
// The app's pages are its own files; the shim is added in front of the app's first script.
function serveStatic(res, rel) {
  const file = path.join(APP, path.normalize('/' + rel).slice(1));
  if (!file.startsWith(APP + path.sep) && file !== APP) return send(res, 404, 'Not found', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    const ext = path.extname(file);
    if (ext === '.html') buf = Buffer.from(buf.toString('utf8')
      .replace('</head>', '<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icon-180.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Eavesfold">\n</head>')
      .replace('<script src="core.js"></script>', '<script src="claude-shim.js"></script>\n<script src="push-client.js"></script>\n<script src="core.js"></script>'));
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'" });
    res.end(buf);
  });
}

/* ---------- routes ---------- */
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  // Log every request except probes, with the source address (shows which path traffic arrives by).
  if (p !== '/healthz') console.log(new Date().toISOString(), req.socket.remoteAddress, req.method, req.headers.host, req.url);
  try {
    if (p === '/healthz') return send(res, 200, 'ok', 'text/plain');
    if (!hostOk(req.headers.host)) { console.warn('refused Host', req.headers.host); return send(res, 421, 'Unknown host', 'text/plain'); }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-eavesfold'] !== '1') return send(res, 403, { code: 'permission_denied', message: 'missing X-Eavesfold header' });
    if (p === '/api/db/all' && req.method === 'GET') return send(res, 200, { docs: Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, v.data])) });
    if (p === '/api/db/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p === '/api/db/doc') {
      const dp = u.searchParams.get('path');
      if (!validDoc(dp)) return send(res, 400, { code: 'invalid_argument', message: 'bad document path' });
      if (req.method === 'PUT') {
        if (contentType(req) !== 'application/json') return send(res, 415, { code: 'invalid_argument', message: 'body must be application/json' });
        const raw = await readBody(req, MAX_DOC + 1024); let data;
        try { data = JSON.parse(raw.toString('utf8')); } catch (e) { return send(res, 400, { code: 'invalid_argument', message: 'body is not JSON' }); }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return send(res, 400, { code: 'invalid_argument', message: 'body must be an object' });
        const n = Buffer.byteLength(JSON.stringify(data));
        if (n > MAX_DOC) return send(res, 400, { code: 'invalid_argument', message: 'document over 256 KiB' });
        const old = docs[dp] ? Buffer.byteLength(JSON.stringify(docs[dp])) : 0;
        if (size - old + n > MAX_STORE) return send(res, 507, { code: 'quota_exceeded', message: 'store is full' });
        const t = Date.now(); const before = docs[dp] && docs[dp].data; docs[dp] = { data, t };
        if (dp.startsWith('log/')) push.onLog(data, before); size += n - old; persist(); broadcast(dp, data, t);
        return send(res, 200, { ok: true, t });
      }
      if (req.method === 'DELETE') { if (docs[dp]) { size -= Buffer.byteLength(JSON.stringify(docs[dp])); delete docs[dp]; persist(); broadcast(dp, null, Date.now()); } return send(res, 200, { ok: true }); }
      return send(res, 405, { code: 'invalid_argument', message: 'method' });
    }
    // One-time move of existing data: only into an empty store, unless ?replace=1.
    // Off unless EAVESFOLD_IMPORT=1 (values.yaml eavesfold.importEnabled).
    if (p === '/api/db/import' && req.method === 'POST') {
      if (!IMPORT) return send(res, 404, { code: 'not_found', message: 'import is off (eavesfold.importEnabled)' });
      if (contentType(req) !== 'application/json') return send(res, 415, { code: 'invalid_argument', message: 'body must be application/json' });
      const raw = await readBody(req, MAX_STORE); let j;
      try { j = JSON.parse(raw.toString('utf8')); } catch (e) { return send(res, 400, { code: 'invalid_argument', message: 'not JSON' }); }
      if (Object.keys(docs).length && u.searchParams.get('replace') !== '1') return send(res, 409, { code: 'invalid_argument', message: 'store is not empty; add ?replace=1 to overwrite' });
      const incoming = j.docs || Object.fromEntries([...(j.items || []).map(r => { const { id, ...d } = r; return ['items/' + id, d]; }), ...(j.home ? [['home/settings', j.home]] : [])]);
      const next = {}; const t = Date.now();
      for (const [k, v] of Object.entries(incoming)) if (validDoc(k) && v && typeof v === 'object' && !Array.isArray(v)) next[k] = { data: v, t };
      docs = next; size = Buffer.byteLength(JSON.stringify(docs)); persist();
      for (const [k, v] of Object.entries(docs)) broadcast(k, v.data, t);
      return send(res, 200, { ok: true, imported: Object.keys(docs).length });
    }
    if (p === '/api/push/key' && req.method === 'GET') return send(res, 200, { key: push.publicKey });
    if (p.startsWith('/api/push/') && req.method === 'POST') {
      if (contentType(req) !== 'application/json') return send(res, 415, { code: 'invalid_argument', message: 'body must be application/json' });
      let j; try { j = JSON.parse((await readBody(req, 8192)).toString('utf8')) || {}; } catch (e) { return send(res, 400, { code: 'invalid_argument', message: 'not JSON' }); }
      const ep = String(j.endpoint || (j.subscription || {}).endpoint || '');
      if (p === '/api/push/subscribe') { const rec = push.subscribe(j.subscription, j.person, j.prefs); return rec ? send(res, 200, { ok: true, person: rec.person, prefs: rec.prefs }) : send(res, 400, { code: 'invalid_argument', message: 'not a push subscription this server can use' }); }
      if (p === '/api/push/unsubscribe') { push.unsubscribe(ep); return send(res, 200, { ok: true }); }
      if (p === '/api/push/status') { const s = push.find(ep); return send(res, 200, s ? { subscribed: true, person: s.person, prefs: s.prefs } : { subscribed: false }); }
      if (p === '/api/push/test') { const r = await push.test(ep); return send(res, r.status >= 200 && r.status < 300 ? 200 : 502, r); }
      return send(res, 404, { code: 'not_found', message: 'no such push route' });
    }
    if (p === '/api/assets' && req.method === 'POST') {
      const type = contentType(req);
      if (!IMG[type]) return send(res, 415, { code: 'unsupported_type', message: 'Only JPEG, PNG, WebP or GIF photos' });
      const buf = await readBody(req, MAX_ASSET);
      if (!buf.length) return send(res, 400, { code: 'invalid_request', message: 'empty' });
      const id = crypto.randomBytes(16).toString('hex');
      fs.writeFileSync(path.join(ASSETS, id + IMG[type]), buf);
      return send(res, 200, { id, url: '/_blob/' + id, sizeBytes: buf.length, contentType: type });
    }
    if (p.startsWith('/_blob/') && req.method === 'GET') {
      const id = p.slice(7);
      if (!/^[a-f0-9]{32}$/.test(id)) return send(res, 404, 'Not found', 'text/plain');
      const hit = Object.entries(IMG).find(([, ext]) => fs.existsSync(path.join(ASSETS, id + ext)));
      if (!hit) return send(res, 404, 'Not found', 'text/plain');
      res.writeHead(200, { 'Content-Type': hit[0], 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(ASSETS, id + hit[1])).pipe(res);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    return serveStatic(res, p === '/' ? 'index.html' : p.slice(1));
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { code: e.status === 413 ? 'invalid_argument' : 'unavailable', message: e.message });
    else res.end();
  }
});
server.listen(PORT, () => console.log(`Eavesfold Home on :${PORT}, ${Object.keys(docs).length} documents`));
