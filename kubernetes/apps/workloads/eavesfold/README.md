# Pino (formerly Eavesfold Home)

Shared household organizer. The code, tests, settings and image are in
[bxker/pino](https://github.com/bxker/pino); this folder only deploys it. Resource names
stay `eavesfold`, because renaming them would move the data volume and the address.

- **Addresses:** `https://eavesfold.<tailnet>.ts.net` (Tailscale Ingress; needs MagicDNS and
  HTTPS Certificates on in the admin console's DNS page), `http://192.168.1.202` on the home
  LAN, and `http://10.43.0.80` through the subnet router.
- **No login:** anyone on the tailnet or the home LAN can use it
  (`templates/network-policy.yaml`).
- **Data:** `/data` on the `eavesfold-data` Longhorn volume, which ArgoCD never prunes or
  deletes. It holds `db.json`, photos, and the notification keys. Back it up with a Longhorn
  recurring snapshot or backup, and never commit it: this repo is public.
- **Updates:** Renovate opens a PR for each new version. To go back, revert that PR.
- **Import:** use Import a file in the app (Family & settings). `POST /api/db/import`, which
  can replace the whole store, is off unless `eavesfold.importEnabled` is `true`.
