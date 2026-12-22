# Pino (formerly Eavesfold Home)

Shared household organizer. The code, tests, settings and image are in
[bxker/pino](https://github.com/bxker/pino); this folder only deploys it. Resource names
stay `eavesfold`, because renaming them would move the data volume.

- **Address:** `https://pino.<tailnet>.ts.net` (Tailscale Ingress; needs MagicDNS and
  HTTPS Certificates on in the admin console's DNS page). Signing in needs https, so
  `http://192.168.1.202` and `http://10.43.0.80` only say to use that address.
- **Accounts:** everyone signs in, and sees only their own households. While there are no
  accounts, the pod's log shows a setup code (a new one at each start) for making the first.
  There is no password reset by email, only each person's recovery code.
- **Data:** `/data` on the `eavesfold-data` Longhorn volume, which ArgoCD never prunes or
  deletes. It holds accounts, every household's documents and photos, and the notification
  keys. Never commit it: this repo is public.
- **Backups:** Pino writes one to the `eavesfold-backups` volume every night at 3:00 and one before
  each update, and keeps them for 30 days. Family & settings shows when the last one was made. To go
  back to one, set `restore` in `values.yaml` to its name without `pino-` and `.tar.gz`
  (`2027-01-04`), and merge. Pino backs up the current data first and restores only once. Then set
  it back to `""`. If there is no such backup, the pod's log lists the ones there are. Both volumes
  are on the same Proxmox disk, so this doesn't replace the off-host VM backups
  (docs/GETTING-STARTED.md, Step 8).
- **Updates:** Renovate opens a PR for each new version. To go back, revert that PR.
- **Import:** use Import a file in the app (Family & settings).
