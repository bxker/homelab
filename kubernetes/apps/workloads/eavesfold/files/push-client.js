// Notifications on the homelab (server.js adds this script; the Claude artifact has no
// push, so the app only shows this section when window.EF_PUSH exists).
// On iPhone, web push works only from the Home Screen app, over https.
'use strict';
(() => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const supported = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const H = { 'Content-Type': 'application/json', 'X-Eavesfold': '1' };
  const post = (p, body) => fetch(p, { method: 'POST', headers: H, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})).then(j => ({ ok: r.ok, ...j })));
  // Only someone who tapped "This is me" on this device; otherwise the device gets everything.
  const who = () => { try { return typeof ME !== 'undefined' && ME ? ME : null; } catch (e) { return null; } };
  const redraw = () => { try { if (typeof U !== 'undefined' && U.view === 'family' && typeof render === 'function') render(); } catch (e) {} };
  const say = m => { try { toast(m); } catch (e) {} };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const keyBytes = k => { const s = atob(k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); };

  const S = { phase: 'checking', prefs: { reminders: true, changes: true }, person: null, busy: false };
  let reg = null;

  async function refresh() {
    if (!window.isSecureContext) S.phase = 'http';
    else if (!supported()) S.phase = ios && !standalone() ? 'install' : 'unsupported';
    else if (ios && !standalone()) S.phase = 'install';
    else if (Notification.permission === 'denied') S.phase = 'denied';
    else {
      try {
        reg = reg || await navigator.serviceWorker.register('sw.js');
        const sub = await reg.pushManager.getSubscription();
        if (!sub) S.phase = 'off';
        else {
          const st = await post('/api/push/status', { endpoint: sub.endpoint });
          // The server forgot this device, or "This is me" changed: tell it again.
          if (!st.subscribed || st.person !== who()) { const r = await post('/api/push/subscribe', { subscription: sub.toJSON(), person: who(), prefs: st.prefs || S.prefs }); if (r.ok) { S.prefs = r.prefs; S.person = r.person; } }
          else { S.prefs = st.prefs; S.person = st.person; }
          S.phase = 'on';
        }
      } catch (e) { console.warn('push status', e); S.phase = 'error'; }
    }
    redraw();
  }

  async function on() {
    // Ask first, straight from the tap: iOS only shows the prompt for a user gesture.
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { S.phase = perm === 'denied' ? 'denied' : 'off'; redraw(); return; }
    S.busy = true; redraw();
    try {
      reg = reg || await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      const { key } = await fetch('/api/push/key').then(r => r.json());
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      const r = await post('/api/push/subscribe', { subscription: sub.toJSON(), person: who(), prefs: S.prefs });
      if (!r.ok) throw new Error(r.message || 'server refused');
      S.prefs = r.prefs; S.person = r.person; S.phase = 'on';
      say('Notifications are on for this device');
    } catch (e) { console.warn('push on', e); say('Couldn’t turn on notifications: ' + (e.message || e)); }
    S.busy = false; redraw();
  }
  async function off() {
    try { const sub = reg && await reg.pushManager.getSubscription(); if (sub) { await post('/api/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); } } catch (e) {}
    S.phase = 'off'; redraw(); say('Notifications are off for this device');
  }
  async function test() {
    const sub = reg && await reg.pushManager.getSubscription(); if (!sub) return refresh();
    const r = await post('/api/push/test', { endpoint: sub.endpoint });
    say(r.ok ? 'Sent. It should arrive in a few seconds.' : 'The test didn’t go through (' + (r.status || 'no connection') + ').');
  }
  async function pref(k) {
    S.prefs = { ...S.prefs, [k]: !S.prefs[k] }; redraw();
    const sub = reg && await reg.pushManager.getSubscription(); if (sub) await post('/api/push/subscribe', { subscription: sub.toJSON(), person: who(), prefs: S.prefs });
  }

  function html() {
    const h = '<h2>Notifications</h2>';
    const note = t => `${h}<p class="note" style="margin-top:0">${t}</p>`;
    switch (S.phase) {
      case 'checking': return note('Checking…');
      case 'http': return note(`Notifications need the secure address. Open <b>https://${esc(location.hostname.split('.')[0])}.</b><i>your-tailnet</i><b>.ts.net</b> instead, add it to your Home Screen, and turn them on there.`);
      case 'install': return note('Add Eavesfold to your Home Screen first: tap <b>Share</b>, then <b>Add to Home Screen</b>. Open it from the new icon and come back here to turn notifications on.');
      case 'unsupported': return note('This browser can’t receive notifications from Eavesfold.');
      case 'denied': return note(ios ? 'Notifications are blocked. Turn them on in the iPhone’s <b>Settings → Notifications → Eavesfold</b>, then come back here.' : 'Notifications are blocked for this site. Allow them in the browser’s site settings, then reload.');
      case 'error': return note('Couldn’t check notifications. <button type="button" class="btn sm" data-act="push-refresh">Try again</button>');
      case 'off': return `${h}<p class="note" style="margin-top:0">Get reminders for events and tasks, an 8am summary of what’s due today, and a heads-up when someone else adds or finishes something. Each device is set up separately.</p><div class="btns"><button type="button" class="btn primary" data-act="push-on"${S.busy ? ' disabled' : ''}>${S.busy ? 'Turning on…' : 'Turn on notifications'}</button></div>`;
      case 'on': {
        const tog = (k, label) => `<button type="button" class="btn" data-act="push-pref" data-id="${k}" aria-pressed="${!!S.prefs[k]}">${S.prefs[k] ? '✓ ' : ''}${label}</button>`;
        let name = ''; try { name = S.person ? pName(S.person) : ''; } catch (e) {}
        return `${h}<p class="note" style="margin-top:0">On for this device${name ? ', for ' + esc(name) : ''}. ${S.person ? '' : 'Tap “This is me” above so you only get your own reminders. '}Reminders are events at their reminder time, tasks with a time, and an 8am summary of what’s due today.</p><div class="btns">${tog('reminders', 'Reminders')}${tog('changes', 'Changes by others')}</div><div class="btns"><button type="button" class="btn" data-act="push-test">Send a test</button><button type="button" class="btn" data-act="push-off">Turn off on this device</button></div>`;
      }
    }
    return '';
  }

  window.EF_PUSH = { html, on, off, test, pref, refresh, state: S };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh); else refresh();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.phase !== 'on') refresh(); });
})();
