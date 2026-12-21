// Tests for server.js: run with `node --test` from this directory (no dependencies).
// Kept out of the ConfigMap by ../.helmignore.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on('error', reject);
});

async function start(env = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eavesfold-'));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: { ...process.env, APP_DIR: __dirname, DATA_DIR: data, PORT: String(port), EAVESFOLD_HOSTS: 'eavesfold', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('Eavesfold Home on')) resolve(); });
    child.on('exit', code => reject(new Error(`server exited ${code}`)));
  });
  return { port, data, stop: () => new Promise(r => { child.on('exit', r); child.kill('SIGTERM'); }) };
}

function req(srv, method, url, { host = 'eavesfold', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: srv.port, method, path: url, headers: { Host: host, ...headers } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}

const JSON_WRITE = { 'Content-Type': 'application/json', 'X-Eavesfold': '1' };
const DOC = '/api/db/doc?path=items/a';
const all = async srv => JSON.parse((await req(srv, 'GET', '/api/db/all')).body).docs;

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.stop(); });

test('a host the app was never given is refused, so DNS rebinding reads nothing', async () => {
  assert.equal((await req(srv, 'GET', '/api/db/all', { host: 'evil.example' })).status, 421);
  assert.equal((await req(srv, 'GET', '/', { host: 'evil.example:8080' })).status, 421);
});

test('the app name, its tailnet name, localhost and IP addresses are accepted', async () => {
  for (const host of ['eavesfold', 'eavesfold.tail1234.ts.net', 'EAVESFOLD:80', 'localhost:8080', '192.168.1.202', '10.43.0.80:80', '100.101.102.103', '[::1]:8080']) {
    assert.equal((await req(srv, 'GET', '/api/db/all', { host })).status, 200, host);
  }
});

test('health probes pass whatever the Host header is', async () => {
  assert.equal((await req(srv, 'GET', '/healthz', { host: 'anything.example' })).status, 200);
});

test('writes without the app header are refused and change nothing', async () => {
  assert.equal((await req(srv, 'PUT', DOC, { headers: { 'Content-Type': 'application/json' }, body: '{"x":1}' })).status, 403);
  assert.equal((await req(srv, 'PUT', DOC, { headers: { 'Content-Type': 'text/plain' }, body: '{"x":1}' })).status, 403);
  assert.deepEqual(await all(srv), {});
});

test('document writes must be JSON', async () => {
  assert.equal((await req(srv, 'PUT', DOC, { headers: { 'Content-Type': 'text/plain', 'X-Eavesfold': '1' }, body: '{"x":1}' })).status, 415);
  assert.deepEqual(await all(srv), {});
});

test('the app can still write and delete documents', async () => {
  assert.equal((await req(srv, 'PUT', DOC, { headers: JSON_WRITE, body: '{"x":1}' })).status, 200);
  assert.deepEqual(await all(srv), { 'items/a': { x: 1 } });
  assert.equal((await req(srv, 'DELETE', DOC)).status, 403);
  assert.deepEqual(await all(srv), { 'items/a': { x: 1 } });
  assert.equal((await req(srv, 'DELETE', DOC, { headers: { 'X-Eavesfold': '1' } })).status, 200);
  assert.deepEqual(await all(srv), {});
});

test('photo uploads need the app header', async () => {
  assert.equal((await req(srv, 'POST', '/api/assets', { headers: { 'Content-Type': 'image/png' }, body: 'png' })).status, 403);
  assert.equal((await req(srv, 'POST', '/api/assets', { headers: { 'Content-Type': 'image/png', 'X-Eavesfold': '1' }, body: 'png' })).status, 200);
});

test('a CORS preflight is never approved', async () => {
  const r = await req(srv, 'OPTIONS', DOC, { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'x-eavesfold' } });
  assert.equal(r.headers['access-control-allow-origin'], undefined);
  assert.ok(r.status >= 400);
});

test('import is off unless EAVESFOLD_IMPORT=1', async () => {
  await req(srv, 'PUT', DOC, { headers: JSON_WRITE, body: '{"keep":true}' });
  const r = await req(srv, 'POST', '/api/db/import?replace=1', { headers: JSON_WRITE, body: '{"docs":{}}' });
  assert.equal(r.status, 404);
  assert.deepEqual(await all(srv), { 'items/a': { keep: true } });
});

test('with import on, it still needs the app header and JSON', async () => {
  const on = await start({ EAVESFOLD_IMPORT: '1' });
  try {
    const body = '{"docs":{"items/b":{"y":2}}}';
    assert.equal((await req(on, 'POST', '/api/db/import', { headers: { 'Content-Type': 'text/plain' }, body })).status, 403);
    assert.equal((await req(on, 'POST', '/api/db/import', { headers: { 'Content-Type': 'text/plain', 'X-Eavesfold': '1' }, body })).status, 415);
    assert.deepEqual(await all(on), {});
    assert.equal((await req(on, 'POST', '/api/db/import', { headers: JSON_WRITE, body })).status, 200);
    assert.deepEqual(await all(on), { 'items/b': { y: 2 } });
  } finally { await on.stop(); }
});

test('the page gets the manifest, icon and push client; the app files stay unchanged', async () => {
  const r = await req(srv, 'GET', '/');
  assert.match(r.body, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(r.body, /<link rel="apple-touch-icon" href="icon-180.png">/);
  assert.match(r.body, /<script src="claude-shim.js"><\/script>\n<script src="push-client.js"><\/script>\n<script src="core.js"><\/script>/);
  assert.equal((await req(srv, 'GET', '/manifest.webmanifest')).headers['content-type'], 'application/manifest+json');
  assert.equal((await req(srv, 'GET', '/sw.js')).status, 200);
});

test('push: a public key is offered, and only real push subscriptions are stored', async () => {
  const k = JSON.parse((await req(srv, 'GET', '/api/push/key')).body).key;
  assert.equal(Buffer.from(k, 'base64url').length, 65);
  const ecdh = require('node:crypto').createECDH('prime256v1'); ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: require('node:crypto').randomBytes(16).toString('base64url') };
  const sub = (endpoint, h = JSON_WRITE) => req(srv, 'POST', '/api/push/subscribe', { headers: h, body: JSON.stringify({ subscription: { endpoint, keys }, person: 'mag' }) });
  assert.equal((await sub('https://web.push.apple.com/abc', { 'Content-Type': 'application/json' })).status, 403);
  assert.equal((await sub('https://evil.example/abc')).status, 400);
  assert.equal((await sub('https://web.push.apple.com/abc')).status, 200);
  const st = JSON.parse((await req(srv, 'POST', '/api/push/status', { headers: JSON_WRITE, body: '{"endpoint":"https://web.push.apple.com/abc"}' })).body);
  assert.deepEqual(st, { subscribed: true, person: 'mag', prefs: { reminders: true, changes: true } });
  assert.equal((await req(srv, 'POST', '/api/push/unsubscribe', { headers: JSON_WRITE, body: '{"endpoint":"https://web.push.apple.com/abc"}' })).status, 200);
  assert.equal(JSON.parse((await req(srv, 'POST', '/api/push/status', { headers: JSON_WRITE, body: '{"endpoint":"https://web.push.apple.com/abc"}' })).body).subscribed, false);
  assert.ok(fs.existsSync(path.join(srv.data, 'vapid.json')), 'VAPID keys live on the data volume');
});
