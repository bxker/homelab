# Talos + GitOps on Proxmox

Everything below is driven from this repo. Two reconcilers, one source of truth:

```
 GitHub (dinosath/homelab, branch main)
        │ pull every 10 min (homelab-reconcile.timer)             │ ArgoCD (in-cluster)
        ▼                                                         ▼
 ┌──────────────────────────── Proxmox VE ─────────────────────────────────────────┐
 │  LXC 110 gitops-runner   ──tofu apply──►  VMs 120-122 Talos (1 CP + 2 workers)    │
 │  Debian 13, 2C/2G         (bpg/proxmox,    VMs 130-131 agent-N (Debian 13 cloud)  │
 │  mise, tofu, talosctl,     siderolabs/talos, Cilium via helm)  ──► Kubernetes ──► apps
 │  kubectl, helm                                                                    │
 └───────────────────────────────────────────────────────────────────────────────────┘
```

| Layer | Declared in | Reconciled by |
|-------|-------------|---------------|
| Runner LXC | `bootstrap/create-runner.sh` | run once on the Proxmox host |
| VMs, Talos config, bootstrap, Cilium | `terraform/` | runner: `bootstrap/reconcile.sh` |
| Cluster apps | `kubernetes/apps/` | ArgoCD (app-of-apps) |

## Addresses and IDs

| What | ID | IP |
|------|----|----|
| gitops-runner (LXC) | 110 | 192.168.1.160 |
| talos-cp-1 | 120 | 192.168.1.171 (Kubernetes API) |
| talos-worker-1/2 | 121/122 | 192.168.1.172/.173 |
| agent-1/2 | 130/131 | 192.168.1.181/.182 (user `debian`) |
| MetalLB pool | | 192.168.1.200-250 |

All overridable in `terraform/variables.tf` (`talos_*_ips`, `agent_ips`, ...). Set
`agent_ips = []` for no agent VMs. VMID 100 is left to whatever else runs on the host.

## Bootstrapping from nothing

On the Proxmox host, in a checkout of this repo:

```bash
apt install jq
bootstrap/create-runner.sh          # LXC, toolchain, API token, SSH key, /etc/homelab/env
pct exec 110 -- bash -lc 'cd /opt/homelab && mise run reconcile'     # first apply
pct exec 110 -- systemctl enable --now homelab-reconcile.timer       # then every 10 min
```

The runner holds a Proxmox API token (`root@pam!gitops`, no privilege separation) and an
SSH key authorised on the host: it can do anything on the host. Keep the LXC private.
`/etc/homelab/env` is the only place the secret lives.

## What `reconcile` does

1. `git fetch` + fast-forward to `origin/$HOMELAB_BRANCH` (default `main`).
2. `tofu plan`. No changes: stop. Changes: apply, **unless the plan destroys or replaces
   anything** — then it refuses and exits 2. Read `terraform/plan.log`, then
   `touch /etc/homelab/allow-destroy`; the next run applies once and removes the flag.
3. Write `~/.kube/homelab.yaml` and `~/.talos/homelab.yaml`; install ArgoCD with
   `mise run gitops` if the cluster has none.

State (`terraform/terraform.tfstate`, includes the Talos secrets) lives on the runner and
is protected only by Proxmox backups of CT 110: add it to your backup job.

## Day-2

```bash
pct exec 110 -- bash -lc 'cd /opt/homelab && mise run status'
pct enter 110     # then: export TALOSCONFIG=~/.talos/homelab.yaml; talosctl health
```

- **Add a worker/agent:** add an IP to `talos_worker_ips` / `agent_ips`, push, wait.
- **Upgrade Talos:** bump `talos_version` (the factory installer image changes), then
  `talosctl upgrade --image factory.talos.dev/nocloud-installer/<schematic>:<version> -n <ip>`
  one node at a time. VM disks are never replaced (`ignore_changes` on the image).
- **Longhorn on Talos:** the image carries `iscsi-tools` and `util-linux-tools`, and each worker has a
  second 100 GB disk mounted at `/var/mnt/longhorn` (`UserVolumeConfig`). Longhorn stays off the
  control plane (default taint). Talos' default Pod Security is relaxed to `privileged`.
- **CNI:** Cilium (no kube-proxy replacement) is installed by OpenTofu because nodes are
  NotReady without one. It also enforces the repo's NetworkPolicies.

## First push

Until this branch is merged to `main` on GitHub, the runner's timer must stay disabled
(it would pull the old tree) and `mise run gitops` must not run: ArgoCD tracks `main`.
