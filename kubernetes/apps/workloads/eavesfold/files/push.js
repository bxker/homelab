// Web push for Eavesfold Home: VAPID keys, subscriptions, message encryption
// (RFC 8291, aes128gcm) and the reminder schedule. No dependencies.
//
// What gets sent, in the server's time zone (TZ):
// - events with a start time: at the event's reminder (default 10 minutes before)
// - tasks with a due time: at that time
// - a morning summary at 8:00: all-day events, tasks, bills and house jobs due today
// - "changes by others": what another person added or finished, gathered for a minute
// Items with people assigned go only to those people's devices; unassigned items go
// to everyone. A device belongs to whoever tapped "This is me" on it.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

const b64u = b => Buffer.from(b).toString('base64url');
const unb64u = s => Buffer.from(String(s || ''), 'base64url');
// Only real push services: the endpoint comes from the browser, and the pod reaches
// nothing but the internet, but don't let a request turn it into a generic fetcher.
const PUSH_HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const okEndpoint = e => { try { const u = new URL(e); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(r => r.test(u.hostname)); } catch (x) { return false; } };

/* ---------- encryption (RFC 8291) ---------- */
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
function encrypt(payload, p256dh, auth) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  if (ua.length !== 65 || ua[0] !== 4 || secret.length !== 16) throw new Error('bad subscription keys');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const as = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua);
  const ikm = hmac(hmac(secret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, Buffer.from([1])]));
  const salt = crypto.randomBytes(16), prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'latin1')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'latin1')).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head[20] = 65;
  return Buffer.concat([head, as, body]);
}

/* ---------- local dates (the server runs with TZ set to the household's zone) ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (day, hm) => new Date(`${day}T${hm || '00:00'}:00`).getTime();
const addDays = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((at(a, '12:00') - at(b, '12:00')) / 864e5);
const hm12 = s => { const [h, m] = String(s).split(':').map(Number); return `${h % 12 || 12}${m ? ':' + pad(m) : ''}${h < 12 ? 'am' : 'pm'}`; };
const money = c => '$' + (Math.round(+c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function eventOn(e, day) { // same rules as the app's eventOn (core.js)
  if (!e.date) return false;
  if (e.date === day) return true;
  if (day < e.date || (e.until && day > e.until)) return false;
  if (e.repeat === 'weekly') return diffDays(day, e.date) % 7 === 0;
  if (e.repeat === 'biweekly') return diffDays(day, e.date) % 14 === 0;
  if (e.repeat === 'monthly') return +day.slice(8) === +e.date.slice(8);
  if (e.repeat === 'yearly') return day.slice(5) === e.date.slice(5);
  return false;
}

/* ---------- what is due between two moments ---------- */
// Returns [{ key, at, title, body, who, tag, url }]; who = [] means everyone.
function due(items, from, to) {
  const out = [];
  const days = []; for (let d = addDays(ymd(new Date(from)), -1); d <= addDays(ymd(new Date(to)), 1); d = addDays(d, 1)) days.push(d);
  const push = (key, t, n) => { if (t > from && t <= to) out.push({ key, at: t, ...n }); };
  for (const r of items) {
    const who = Array.isArray(r.who) ? r.who : [];
    if (r.type === 'event' && r.start && r.alert !== 'none') {
      const mins = r.alert === '' || r.alert == null ? 10 : +r.alert;
      for (const day of days) if (eventOn(r, day)) push(`ev:${r.id}:${day}`, at(day, r.start) - mins * 6e4, { who, tag: 'ev-' + r.id,
        title: r.title, body: (mins === 0 ? 'Now' : mins >= 1440 ? 'Tomorrow at ' + hm12(r.start) : 'At ' + hm12(r.start)) + (r.where ? ' · ' + r.where : ''), url: '/#calendar' });
    }
    if (r.type === 'task' && !r.done && r.due && r.time) push(`tk:${r.id}:${r.due}T${r.time}`, at(r.due, r.time), { who, tag: 'tk-' + r.id, title: 'To do: ' + r.title, body: 'Due now', url: '/#tasks' });
  }
  // Morning summary at 8:00 for each day in the window.
  for (const day of days) {
    const t = at(day, '08:00'); if (!(t > from && t <= to)) continue;
    const lines = [];
    for (const r of items) {
      const who = Array.isArray(r.who) ? r.who : [];
      if (r.type === 'event' && !r.start && r.alert !== 'none' && eventOn(r, day)) lines.push({ who, s: r.title });
      else if (r.type === 'task' && !r.done && r.due === day && !r.time) lines.push({ who, s: r.title });
      else if (r.type === 'task' && !r.done && r.due && r.due < day && !r.time) lines.push({ who, s: r.title + ' (late)', late: true });
      else if (r.type === 'bill' && !r.paidFor && !r.autopay && r.due === day) lines.push({ who, s: 'Pay ' + r.title + (r.amount ? ' ' + money(r.amount) : '') });
      else if (r.type === 'routine' && r.next && r.next <= day) lines.push({ who, s: r.title });
    }
    if (lines.length) out.push({ key: 'am:' + day, at: t, summary: lines, tag: 'today', url: '/#today' });
  }
  return out;
}

/* ---------- the service ---------- */
function createPush({ dataDir, getItems, getPeople, subject }) {
  const FILE = path.join(dataDir, 'push.json');
  const KEYS = path.join(dataDir, 'vapid.json');
  let st = { subs: [], sent: {}, lastRun: 0 };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch (e) {}
  // VAPID keys are made once and kept on the data volume (never in Git).
  let vapid;
  try { vapid = JSON.parse(fs.readFileSync(KEYS, 'utf8')); } catch (e) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    vapid = { jwk: privateKey.export({ format: 'jwk' }) };
    fs.writeFileSync(KEYS, JSON.stringify(vapid), { mode: 0o600 });
  }
  const priv = crypto.createPrivateKey({ key: vapid.jwk, format: 'jwk' });
  const publicKey = b64u(Buffer.concat([Buffer.from([4]), unb64u(vapid.jwk.x), unb64u(vapid.jwk.y)]));
  const jwts = new Map();
  function jwt(aud) {
    const hit = jwts.get(aud); if (hit && hit.exp - 3600 > Date.now() / 1000) return hit.token;
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const unsigned = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64u(JSON.stringify({ aud, exp, sub: subject }));
    const token = unsigned + '.' + b64u(crypto.sign('sha256', Buffer.from(unsigned), { key: priv, dsaEncoding: 'ieee-p1363' }));
    jwts.set(aud, { token, exp }); return token;
  }
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { fs.writeFile(FILE + '.tmp', JSON.stringify(st), e => { if (!e) fs.rename(FILE + '.tmp', FILE, () => {}); }); }, 200); };

  function sendTo(sub, msg, urgency = 'normal') {
    return new Promise(resolve => {
      let body; try { body = encrypt(JSON.stringify(msg), sub.keys.p256dh, sub.keys.auth); } catch (e) { return resolve({ status: 0, error: e.message }); }
      const u = new URL(sub.endpoint);
      const req = https.request(u, { method: 'POST', timeout: 15000, headers: {
        'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Content-Length': body.length,
        TTL: '86400', Urgency: urgency, ...(msg.tag ? { Topic: String(msg.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
        Authorization: `vapid t=${jwt(u.origin)}, k=${publicKey}` } }, res => {
        let txt = ''; res.on('data', c => { if (txt.length < 500) txt += c; });
        res.on('end', () => {
          if (res.statusCode === 404 || res.statusCode === 410) { st.subs = st.subs.filter(s => s.endpoint !== sub.endpoint); save(); console.log('push: subscription gone, removed'); }
          else if (res.statusCode >= 300) console.warn('push: send failed', res.statusCode, txt.slice(0, 200));
          resolve({ status: res.statusCode, error: res.statusCode >= 300 ? txt.slice(0, 200) : undefined });
        });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', e => { console.warn('push: send error', e.message); resolve({ status: 0, error: e.message }); });
      req.end(body);
    });
  }
  const forPerson = (sub, who) => !who.length || !sub.person || who.includes(sub.person);

  async function tick(now = Date.now()) {
    const from = Math.max(st.lastRun || 0, now - 15 * 6e4); // catch up at most 15 minutes after a restart
    st.lastRun = now;
    const subs = st.subs.filter(s => s.prefs.reminders !== false);
    if (subs.length) {
      for (const n of due(getItems(), from, now)) {
        if (st.sent[n.key]) continue; st.sent[n.key] = now;
        for (const sub of subs) {
          if (n.summary) {
            const mine = n.summary.filter(l => forPerson(sub, l.who));
            if (!mine.length) continue;
            await sendTo(sub, { title: mine.length === 1 ? 'Today' : `Today: ${mine.length} things`, body: mine.slice(0, 6).map(l => l.s).join('\n') + (mine.length > 6 ? `\n+${mine.length - 6} more` : ''), tag: n.tag, url: n.url });
          } else if (forPerson(sub, n.who)) await sendTo(sub, { title: n.title, body: n.body, tag: n.tag, url: n.url }, 'high');
        }
      }
    }
    for (const [k, t] of Object.entries(st.sent)) if (t < now - 3 * 864e5) delete st.sent[k];
    save();
  }

  // Changes by others: new entries in log/<day>_<person>, gathered for a minute per person.
  const pendingBy = new Map();
  const QUIET = new Set(['edited', 'viewed', 'claimed', 'moved', 'snoozed', 'restored']);
  function onLog(data, old) {
    if (!data || !Array.isArray(data.entries) || !data.who) return;
    const seen = new Set(((old && old.entries) || []).map(e => e.t + '|' + e.id + '|' + e.a));
    const fresh = data.entries.filter(e => !seen.has(e.t + '|' + e.id + '|' + e.a) && !QUIET.has(e.a) && e.title && e.k !== 'home');
    if (!fresh.length) return;
    const p = pendingBy.get(data.who) || { entries: [], timer: null };
    p.entries.push(...fresh);
    if (!p.timer) p.timer = setTimeout(() => flushChanges(data.who), 60000);
    pendingBy.set(data.who, p);
  }
  async function flushChanges(who) {
    const p = pendingBy.get(who); pendingBy.delete(who); if (!p) return;
    const name = (getPeople().find(x => x.id === who) || {}).name || 'Someone';
    const verb = a => ({ added: 'Added', completed: 'Finished', done: 'Finished', paid: 'Paid', planned: 'Planned', deleted: 'Removed', imported: 'Imported' }[a] || a.charAt(0).toUpperCase() + a.slice(1));
    const lines = p.entries.slice(0, 5).map(e => verb(e.a) + ' ' + e.title + (e.d && e.a === 'paid' ? ' · ' + e.d : ''));
    const msg = { title: name, body: lines.join('\n') + (p.entries.length > 5 ? `\n+${p.entries.length - 5} more` : ''), tag: 'chg-' + who, url: '/#activity' };
    for (const sub of st.subs) if (sub.prefs.changes !== false && sub.person && sub.person !== who) await sendTo(sub, msg);
  }

  const timer = setInterval(() => tick().catch(e => console.error('push tick', e)), 30000);
  timer.unref();
  return {
    publicKey,
    count: () => st.subs.length,
    find: endpoint => st.subs.find(s => s.endpoint === endpoint),
    subscribe(sub, person, prefs) {
      if (!sub || !okEndpoint(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return false;
      try { encrypt('x', sub.keys.p256dh, sub.keys.auth); } catch (e) { return false; }
      const prev = st.subs.find(s => s.endpoint === sub.endpoint);
      const rec = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, person: person ? String(person).slice(0, 60) : null,
        prefs: { reminders: prefs ? prefs.reminders !== false : true, changes: prefs ? prefs.changes !== false : true }, created: prev ? prev.created : Date.now() };
      st.subs = [...st.subs.filter(s => s.endpoint !== sub.endpoint), rec].slice(-40);
      save(); return rec;
    },
    unsubscribe(endpoint) { st.subs = st.subs.filter(s => s.endpoint !== endpoint); save(); },
    test(endpoint) { const s = st.subs.find(x => x.endpoint === endpoint); return s ? sendTo(s, { title: 'Eavesfold Home', body: 'Notifications are on for this device.', tag: 'test', url: '/' }, 'high') : Promise.resolve({ status: 404 }); },
    tick, onLog,
  };
}

module.exports = { createPush, encrypt, due, okEndpoint };
