# Pino (formerly Eavesfold Home)

Shared household organizer (calendar, tasks, lists, house jobs, bills, projects, trips,
meals, goals, pages). Served on the tailnet at `https://eavesfold.<tailnet>.ts.net`
(a Tailscale Ingress, its own Tailscale device, with a certificate from Tailscale: turn
on MagicDNS and HTTPS Certificates in the admin console's DNS page), at
`http://10.43.0.80` (through the subnet router, which advertises just that address) and
at `http://192.168.1.202` on the home LAN, which tailnet devices also reach through the
subnet router's existing 192.168.1.0/24 route.

- `files/`: the app's own files, unchanged from the Claude artifact, plus
  `server.js` (static files, a JSON document store on `/data`, live updates over SSE,
  photo uploads) and `claude-shim.js` (stands in for the artifact runtime the app calls
  through `claude.use`). The server adds the shim in front of the app's scripts.
- Shipped as the ConfigMap `eavesfold-files` and run with `node /app/server.js` on the
  official node image: nothing to build. Editing anything in `files/` restarts the pod.
- Data: `/data/db.json` and `/data/assets/` on the `eavesfold-data` Longhorn volume,
  which ArgoCD never prunes or deletes. Back it up with a Longhorn recurring snapshot or backup.
- Access: no login, so anyone on the tailnet or the home LAN can use it (see
  `templates/network-policy.yaml`). Each person taps "This is me" once per device
  (Family & settings), since there is no identity here.
- Cross-site protection: any web page a household member opens can send requests to
  these addresses, so `server.js` answers only Host names it was given
  (`EAVESFOLD_HOSTS`, from `eavesfold.hostname`), `<hostname>.<tailnet>.ts.net` and IP
  addresses (against DNS rebinding), and writes only with the `X-Eavesfold: 1` header
  that `claude-shim.js` sends (a cross-site page can't send it without a CORS
  preflight, which the server never approves). Tests: `cd files && node --test`.

## Notifications (web push)

`push.js` sends reminders through the browsers' push services (Apple, Google, Mozilla):
events at their reminder time (default 10 minutes before), tasks with a due time, an
8am summary of all-day events, tasks, bills and house jobs due that day, and a note when
another person adds or finishes something (gathered for a minute). Times use
`eavesfold.timeZone`. Items assigned to people go only to those people's devices.

- On iPhone, open the https address in Safari, Share → Add to Home Screen, open it from
  the icon, then Family & settings → Notifications → Turn on. Each device is set up
  separately and belongs to whoever tapped "This is me" on it.
- The VAPID key pair is made on first start and kept in `/data/vapid.json` (never in
  Git); subscriptions are in `/data/push.json`. Deleting `vapid.json` invalidates every
  device's subscription (each turns notifications on again).
- The pod's only egress is DNS and https to the internet (`templates/network-policy.yaml`).

## Moving data in from the artifact

Import is off by default. Set `eavesfold.importEnabled: true` in `values.yaml`, let
ArgoCD roll it out, import, then set it back to `false`. The store only accepts an
import while it is empty (add `?replace=1` to overwrite). Never commit the data file:
this repo is public.

```sh
curl -X POST https://eavesfold.<tailnet>.ts.net/api/db/import -H 'Content-Type: application/json' \
  -H 'X-Eavesfold: 1' --data-binary @eavesfold-data.json
```

It also takes the app's own "Full backup (.json)" from Family & settings.
Photos uploaded in the artifact don't move; add them again.

## Updating the app

Copy the artifact's files over `files/` (keep `server.js`, `push.js`, `push-client.js`,
`sw.js`, `manifest.webmanifest`, the icons, the tests and `claude-shim.js`; the
Notifications section in `views2.js` and the `push-*` cases in `actions.js` are
homelab additions), run `node --test` in `files/`, commit, and ArgoCD rolls it out.
