// Tests for push.js: run with `node --test` from this directory (no dependencies).
// Kept out of the ConfigMap by ../.helmignore.
'use strict';
process.env.TZ = 'America/Monterrey';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { encrypt, due, okEndpoint } = require('./push.js');

const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
// The browser's side of RFC 8291, to check what push.js sends.
function decrypt(body, ua, secret) {
  const salt = body.subarray(0, 16), idlen = body[20], as = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  assert.equal(body.readUInt32BE(16), 4096);
  const shared = ua.computeSecret(as);
  const ikm = hmac(hmac(secret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'latin1')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'latin1')).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(pt[pt.length - 1], 2, 'last-record delimiter');
  return pt.subarray(0, -1).toString('utf8');
}

test('a message encrypted for a subscription decrypts with its keys', () => {
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const secret = crypto.randomBytes(16);
  const msg = JSON.stringify({ title: 'Dentist', body: 'At 3pm · Main St' });
  const body = encrypt(msg, ua.getPublicKey().toString('base64url'), secret.toString('base64url'));
  assert.equal(decrypt(body, ua, secret), msg);
});

test('bad subscription keys are refused', () => {
  assert.throws(() => encrypt('x', 'AAAA', crypto.randomBytes(16).toString('base64url')));
});

test('only real push services are accepted as endpoints', () => {
  assert.ok(okEndpoint('https://web.push.apple.com/QGx1'));
  assert.ok(okEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(okEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'));
  for (const e of ['http://web.push.apple.com/x', 'https://evil.example/x', 'https://push.apple.com.evil.example/x', 'https://web.push.apple.com:8443/x', 'https://192.168.1.1/x', 'nonsense']) assert.ok(!okEndpoint(e), e);
});

const T = (day, hm) => new Date(`${day}T${hm}:00`).getTime();
test('timed events fire at their reminder, repeats included, once per window', () => {
  const items = [
    { id: 'a', type: 'event', title: 'Dentist', date: '2027-01-04', start: '15:00', alert: '30', who: ['jacob'] },
    { id: 'b', type: 'event', title: 'Gym', date: '2026-12-28', start: '07:00', repeat: 'weekly', alert: '', who: [] },
    { id: 'c', type: 'event', title: 'Quiet', date: '2027-01-04', start: '09:00', alert: 'none' },
  ];
  const n1 = due(items, T('2027-01-04', '14:29'), T('2027-01-04', '14:31'));
  assert.deepEqual(n1.map(n => n.title), ['Dentist']);
  assert.deepEqual(n1[0].who, ['jacob']);
  assert.equal(n1[0].at, T('2027-01-04', '14:30'));
  const n2 = due(items, T('2027-01-04', '06:49'), T('2027-01-04', '06:50'));
  assert.deepEqual(n2.map(n => n.title), ['Gym'], 'weekly repeat, 10 minutes before by default');
  assert.deepEqual(due(items, T('2027-01-04', '08:50'), T('2027-01-04', '09:00')).filter(n => !n.summary), [], 'no reminder means none');
});

test('the 8am summary lists what is due today', () => {
  const items = [
    { id: 't1', type: 'task', title: 'Call plumber', due: '2027-01-04', done: false, who: ['mag'] },
    { id: 't2', type: 'task', title: 'Old one', due: '2027-01-01', done: false },
    { id: 't3', type: 'task', title: 'Done already', due: '2027-01-04', done: true },
    { id: 'b1', type: 'bill', title: 'Water', due: '2027-01-04', amount: 4250, paidFor: false },
    { id: 'b2', type: 'bill', title: 'Mortgage', due: '2027-01-04', amount: 1, autopay: true },
    { id: 'r1', type: 'routine', title: 'Change filter', next: '2027-01-04' },
    { id: 'e1', type: 'event', title: 'Bin day', date: '2027-01-04' },
  ];
  const n = due(items, T('2027-01-04', '07:59'), T('2027-01-04', '08:00'));
  assert.equal(n.length, 1);
  assert.deepEqual(n[0].summary.map(l => l.s).sort(), ['Bin day', 'Call plumber', 'Change filter', 'Old one (late)', 'Pay Water $42.50'].sort());
  assert.deepEqual(due(items, T('2027-01-04', '08:00'), T('2027-01-04', '08:30')), []);
});

test('tasks with a time fire at that time', () => {
  const n = due([{ id: 'k', type: 'task', title: 'Take bins out', due: '2027-01-05', time: '19:00', done: false }], T('2027-01-05', '18:59'), T('2027-01-05', '19:00'));
  assert.equal(n[0].title, 'To do: Take bins out');
});
