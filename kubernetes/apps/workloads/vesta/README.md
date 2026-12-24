# Vesta

Shared household organizer. The code, tests, settings and image are in
[bxker/vesta](https://github.com/bxker/vesta); this folder only deploys it. It was
called Pino before 2.0: the first start copies the data from `workloads/pino` (`files/fetch.py`),
and waits until it can.

- **Address:** `https://vesta.<domain>`, through Traefik (`infrastructure/home-domain`). Phones tie
  the Home Screen app, its login and its notifications to the address, so changing it means setting
  up each phone again.
- **Accounts:** everyone signs in, and sees only their own households. While there are no
  accounts, the pod's log shows a setup code (a new one at each start) for making the first.
  There is no password reset by email, only each person's recovery code.
- **GitHub or Google:** a second way to sign in, through `infrastructure/sso`. Everyone links it
  themselves in Family & settings; the Vesta password keeps working, and is still needed once on
  each new device.
- **Data:** `/data` on the `vesta-data` Longhorn volume, which ArgoCD never prunes or
  deletes. It holds accounts, every household's documents and photos, and the notification
  keys. Never commit it: this repo is public.
- **Backups:** Vesta writes one to the `vesta-backups` volume every night at 3:00 and one before
  each update, and keeps them for 30 days. Family & settings shows when the last one was made. To go
  back to one, set `restore` in `values.yaml` to its name without `vesta-` (or `pino-`, for older ones) and `.tar.gz`
  (`2027-01-04`), and merge. Vesta backs up the current data first and restores only once. Then set
  it back to `""`. If there is no such backup, the pod's log lists the ones there are. Both volumes
  are on the same Proxmox disk, so `infrastructure/backups` also sends
  the backups, encrypted, to a bucket outside the house.
- **Updates:** Renovate opens a PR for each new version. To go back, revert that PR.
- **Import:** use Import a file in the app (Family & settings).
