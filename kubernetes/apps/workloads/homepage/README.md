# Homepage

[Homepage](https://gethomepage.dev) at `https://<home domain>` itself: a start page with a tile for
every app in this repo, each with live status (pods ready, restarts in the last 24 hours) and an
overview of the cluster (nodes ready, pods not ready, alerts firing, Prometheus targets down).

It is private like the rest: the name points to Traefik's Tailscale address, so it opens on the LAN
and the tailnet only, and the shared sign-in (the emails in `admins`) comes first. Homepage's own
sign-in stays off.

## Before the first visit

Once: in Cloudflare, add an **A** record named `home` with Traefik's Tailscale address (the same as
`*.home`), set to **DNS only**. The `*.home` record doesn't cover the bare domain. The certificate
does: `home-domain` lists it next to the wildcard.

Nothing goes in OpenBao: the status comes from Prometheus, which needs no login.

To put it at a name under the domain instead, such as `start.<home domain>`, set `host` in
`values.yaml`; then no record is needed.

## Tiles

`groups` in `values.yaml`. A tile has `host` (the name under the domain) or `href`, and `namespace`
for its status. CI (`.github/scripts/check-hosts.py`) fails when an address on the domain has no
tile, or a tile opens an address nothing serves, so a new app adds its tile in the same PR.

The tiles aren't found from Ingress annotations: that needs read access to every namespace's pods
and Ingresses (a ClusterRole), which the `workloads` project doesn't allow and the page doesn't
need. Proxmox is a plain link to its LAN address; it has no status.

## How it runs

- Image: `ghcr.io/gethomepage/homepage`, pinned by digest; Renovate proposes new versions. CI
  (`.github/scripts/check-homepage.py`) starts it with the rendered config, read-only as here, and
  checks that the probe, the page and every tile answer.
- Root filesystem read-only. The config folder is the `homepage` ConfigMap (`templates/config.yaml`).
  Homepage exits if a file it looks for is missing and it can't write its sample there, so every
  file is in it, even the empty ones. A change rolls the pod. Next.js's cache and `/tmp` are
  emptyDirs, and logs go to the pod log only (`LOG_TARGETS=stdout`).
- `HOMEPAGE_ALLOWED_HOSTS` lists its address and the pod's own (for the probes).
- Out: DNS and Prometheus only. Icons load in the browser, from cdn.jsdelivr.net. The update check
  is off (it would need GitHub).
- Anyone who opens the page can run PromQL queries through it, which is why it stays behind the
  shared sign-in.
