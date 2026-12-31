# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Stack

Proxmox VE (bare metal) → 3 Ubuntu 24.04 VMs via Terraform (cloud-init) → k3s via Ansible → ArgoCD GitOps.

IPs configured in `mise.toml` env vars and `terraform.tfvars` (both gitignored or loaded from `.env`).

## Common Commands

All tasks run through `mise`:

```bash
mise run all            # full deploy, non-destructive: cluster (provision+k3s) → gitops → configure
mise run infra          # tofu apply; asks first if the plan destroys/replaces anything or updates >1 VM
mise run rebuild        # DESTROY all VMs + data, then cluster (asks for cluster name)
mise run k3s-install    # ansible: install k3s, write ~/.kube/homelab.yaml
mise run k3s-upgrade    # ansible: one node at a time: drain, upgrade to k3s_version, reboot if required
mise run gitops         # install ArgoCD + apply app-of-apps
mise run configure      # ansible: harden Proxmox host
mise run sync           # apply app-of-apps to existing cluster (not a full gitops reinstall)
mise run status         # kubectl get nodes + ArgoCD apps + LB services
mise run deps           # helm dependency build for all wrapper charts
mise run destroy        # tofu destroy (tofu asks for confirmation)
```

Manual Helm operations (local preview only — ArgoCD deploys for real):

```bash
cd kubernetes/apps/infrastructure/metallb
helm dependency build
helm template metallb . --namespace metallb-system
```

## Architecture

### Provisioning Flow

1. **Terraform** (`terraform/k3s-vms.tf`) — downloads Ubuntu 24.04 cloud image via `proxmox_virtual_environment_download_file`, creates 3 VMs with static IPs and SSH key injected via cloud-init. Provider: `bpg/proxmox ~0.66`.

2. **Ansible** (`ansible/playbooks/k3s.yml`) — installs k3s on control plane (`--cluster-init`, tainted `node-role.kubernetes.io/control-plane=true:PreferNoSchedule` so workloads prefer workers while DaemonSets still run there; `--node-taint` only applies when a node registers, so an existing control plane needs `kubectl taint` once), joins workers via node token, patches kubeconfig server address from `127.0.0.1` to the CP IP, writes `~/.kube/homelab.yaml` (never `~/.kube/config`; `mise.toml` sets `KUBECONFIG` to it). SSH uses trust-on-first-use host keys in `ansible/known_hosts` (gitignored); `mise run infra-destroy` clears them. Every node installs `k3s_version` from `ansible/inventory.yml` (Renovate proposes bumps). The playbook never upgrades a node: its first play stops if an installed node runs a different version, so upgrade the nodes with `mise run k3s-upgrade` (`playbooks/k3s-upgrade.yml`: one node at a time, control plane first; drains, re-runs the install script at `k3s_version`, reboots if `/var/run/reboot-required`, waits for Longhorn to heal before the next node). Workers read the join token from `/etc/rancher/k3s/config.yaml` (0600), never from a command line. The server's `/etc/rancher/k3s/config.yaml` disables k3s's bundled Traefik and ServiceLB and exposes controller-manager (10257), scheduler (10259) and etcd (2381) metrics for Prometheus (`tasks/k3s-disable-bundled.yml`); changing it restarts k3s. On a server that still runs them, the playbook migrates once, keeping the `traefik.io` CRDs (see `docs/GETTING-STARTED.md`).

3. **ArgoCD** manages itself: `kubernetes/apps/infrastructure/argocd/` is a Kustomize app (not a wrapper chart) over the pinned upstream v2.13.3 `install.yaml`, plus patches for `argocd-cmd-params-cm` (`server.insecure`) and `argocd-cm` (`terminatingReplicas` ignoreDifferences, Application health check) and the `argocd.<domain>` Ingress. `mise run gitops` bootstraps by applying that same directory server-side, then app-of-apps; from then on the `argocd` app (wave 0, `prune: false`, ServerSideApply) keeps it in sync. Upgrade by bumping the version in the URL, one minor at a time. The argo-helm chart can't adopt an install made from the upstream manifest: its workload selectors add `app.kubernetes.io/instance`, which is immutable.

### GitOps Structure

`kubernetes/apps/app-of-apps.yaml` — root ArgoCD Application. Recurses `kubernetes/apps/` looking for `application.yaml` files, plus `infrastructure/argocd-projects/appprojects.yaml` (synced first, wave -1). Every app auto-deploys when committed.

**Projects** (`appprojects.yaml`): every app names one, never `default`. `infrastructure` (all infra apps, ArgoCD itself) may deploy any kind into its listed namespaces; `workloads` (user apps) may deploy namespaced resources only, plus its own Namespace (needed by `CreateNamespace=true`), and never `ResourceQuota` or `LimitRange`. A new app's namespace goes into its project's `destinations`; CI (`.github/scripts/check-projects.py`) fails the PR otherwise.

**Finalizers:** workload Applications carry `resources-finalizer.argocd.argoproj.io`, so deleting the Application deletes what it deployed. Infrastructure Applications don't, so removing one (Longhorn, OpenBao) never cascades into its data.

Each app is a **wrapper Helm chart**:
```
kubernetes/apps/<infrastructure|workloads>/<app>/
├── Chart.yaml        # declares upstream chart as dependency, pins version
├── values.yaml       # overrides nested under the dependency name as key
├── application.yaml  # ArgoCD Application pointing to this directory
└── templates/        # optional: extra K8s resources (Ingress, CRDs, Secrets)
```

Values for the upstream subchart **must** be nested under the dependency name:
```yaml
# Chart.yaml: dependency name: metallb
metallb:
  speaker:
    frr:
      enabled: false
```

Top-level keys in `values.yaml` go to your `templates/`, not the subchart.

ArgoCD runs `helm dependency build` automatically. Never commit the `charts/` directory.

### Sync Waves

All apps use `argocd.argoproj.io/sync-wave` annotations in `application.yaml` to control ordering. Approximate wave assignments: MetalLB (1) → Traefik / cert-manager / AdGuard Home (2) → Longhorn (3) → OpenBao (4) → External Secrets Operator (5) → Prometheus Stack / Tailscale / Shared sign-in / Alerting (6) → Seafile / Vesta / Vaultwarden / Sure / Homepage (10) → Backups (11).

app-of-apps waits for each wave's child Applications to be Healthy before it applies the next wave (Application health check in `kubernetes/apps/infrastructure/argocd/argocd-cm.yaml`). A fresh bootstrap stops at OpenBao (wave 4) until it is initialized and unsealed (`vault-init`, `vault-unseal`); waves 6–10 also need `vault-setup` and the OpenBao secrets. Every child carries `syncPolicy.retry` (limit 10, 10s→5m), and CI (`.github/scripts/check-apps.py`) fails a child without a sync-wave or retry. Limits seen in the lab:
- Only a child that is Progressing (and briefly Missing) holds a wave. A Degraded child holds later waves for about 10 s.
- A child whose only resources are CRs can report Healthy before they exist. Put an ordering-critical CR in an app that also has a workload, or rely on retry.
- Once synced, a later commit isn't blocked by an unhealthy earlier wave (ApplyOutOfSyncOnly).

### Adding a New App

1. Create `kubernetes/apps/workloads/<app>/` with `Chart.yaml`, `values.yaml`, `application.yaml`
2. Copy `application.yaml` from an existing app of the same kind; update `name`, `path`, `namespace`. Keep `project` (`workloads` or `infrastructure`), the sync-wave annotation, the `syncPolicy.retry` block, the Pod Security labels in `syncPolicy.managedNamespaceMetadata` (warn/audit `restricted`; workloads also enforce `baseline`; CI checks warn/audit) and, for workloads, the finalizer
3. Add the app's namespace to its project's `destinations` in `kubernetes/apps/infrastructure/argocd-projects/appprojects.yaml`
4. Test locally: `helm dependency build && helm template <app> .`
5. Commit and push — ArgoCD picks it up automatically

Update `repoURL` in `app-of-apps.yaml` and all `application.yaml` files to your actual Git remote before first deploy.

### GitHub Actions

`.github/workflows/renovate-approve.yml` — approves pull requests opened by the Renovate app (`renovate[bot]`), except those labelled `major-update`. `renovate.json` covers the wrapper charts' `Chart.yaml` and the images in their `values.yaml` and `templates/`, the Terraform provider, GitHub Actions, the tools in `mise.toml`, the `ansible.posix` collection in `ansible/requirements.yml`, `k3s_version` in `ansible/inventory.yml` and the Signal adapter's python image. It proposes a release after a 3-day wait (Vesta's at once) and opens update PRs only on Mondays (Vesta's on any day); `renovate.json` sets no timezone, so Monday is the hosted app's clock, which is UTC. The Dependency Dashboard issue lists the rest.

### Terraform Notes

The provider reboots a VM whose memory, cpu or `scsi_hardware` changes, and apply updates VMs in parallel. Roll such a change one VM at a time with `tofu plan -target` (steps in `terraform/README.md`), never with a plain `mise run infra`.

`terraform.tfvars` (gitignored) requires `ssh_public_key` — your workstation's public key for SSH access to Ubuntu VMs. Use `local-zfs` for `storage_pool` if Proxmox was installed with ZFS.

### Secrets

Secrets are kept out of Git:
- **`.env`** (gitignored) — Proxmox URL, API token, node name. Loaded by mise via `_.file = ".env"`. See `.env.example` for the template.
- **`terraform.tfvars`** (gitignored) — SSH public key, IPs, storage pool.
- **Kubernetes** — app secrets live in OpenBao (`secret/<app>`) and reach the cluster through an `ExternalSecret` in the app's `templates/` (ClusterSecretStore `openbao`). Current keys: `secret/tailscale`, `secret/seafile`, `secret/grafana`, `secret/signal` (`number`, `recipient`), `secret/sso`, `secret/cloudflare` (`api_token`), `secret/sure`, `secret/b2` (`infrastructure/backups/README.md`). Never put credentials in `values.yaml`. Grafana's admin password rotation needs an extra step (see `docs/GETTING-STARTED.md`).
- **Alerting:** Alertmanager routing lives only in prometheus-stack's `values.yaml` (AlertmanagerConfig CRs are ignored). The Signal adapter in `alerting` has no login, only NetworkPolicies; a NetworkPolicy in prometheus-stack lets only Prometheus and Grafana reach Alertmanager. kube-router lets node-local traffic (node processes, hostNetwork pods) past all of them. Owner setup: `docs/GETTING-STARTED.md` (Signal alerts).
- **Vesta:** `workloads/vesta` runs the image from github.com/bxker/vesta (app code, tests and releases live there); Renovate proposes new versions. Everyone signs in (accounts and households are in the app; the first account needs the setup code from the pod log), over https at `https://vesta.<home domain>` (Traefik; no `sso-admins`, it has its own accounts). Web push needs egress: only DNS + internet 443. Data is JSON files (accounts, one store per household) + photos + push keys on the `vesta-data` volume, nightly backups (30 days) on `vesta-backups` (both Prune=false,Delete=false). Never commit its data. See its `README.md`.
- **Vaultwarden** (`workloads/vaultwarden`): native login at `passwords.<home domain>`. SSO admins can invite and register on the domain. Other users need isolated enrollment (see its README). Keep independent offline recovery credentials.
- **Sure** (`workloads/sure`): personal finance at `finance.<home domain>` (`host` in its `values.yaml`), behind the `sso-admins` Middleware, then Sure's own accounts. Web, Sidekiq worker, PostgreSQL (`sure-postgres`) and Redis (in memory). Secrets in `secret/sure` (`secret_key_base`, `postgres_password`). `TMPDIR` is `/tmp/sure`, made by an init container: Ruby refuses an emptyDir (world-writable, not sticky) as its temporary folder. Egress: DNS + internet 443 (SimpleFIN). Volumes `sure-postgres`, `sure-storage` (Prune=false,Delete=false). See its README.
- **Homepage** (`workloads/homepage`): start page at `https://<home domain>` itself (the certificate lists the bare domain too; it needs its own Cloudflare record), behind the `sso-admins` Middleware. Tiles come from its `values.yaml`, not discovery (no cluster RBAC); `check-hosts.py` fails an address on the domain without a tile, or a tile nothing serves. Status per tile is PromQL against Prometheus (egress: DNS + Prometheus only). No secrets, no data. Config folder is a read-only ConfigMap holding every file Homepage looks for: it exits if one is missing. CI (`check-homepage.py`) starts the image read-only with that config.
- **Backups** (`infrastructure/backups`): nightly restic copies of Sure, Vesta, Vaultwarden, OpenBao and Seafile to B2, encrypted before they leave, plus a `<app>-restore-test` CronJob that only runs by hand. An app with data worth keeping goes into its `values.yaml`. CI (`check-backups.py`) runs the jobs for real.
- **Shared sign-in** (`infrastructure/sso`): at `<app>.<home domain>`, Longhorn, AdGuard, the Traefik dashboard, Sure and Homepage sit behind the `sso-admins` Middleware; ArgoCD, Grafana and Vesta sign in through Dex themselves. OpenBao stays off it, because the sign-in needs its secrets. CI (`check-sso.py`) fails an address on the home domain without a sign-in.
- **Admin UIs without their own login** (Longhorn, AdGuard, Traefik dashboard) sit behind the shared sign-in (`kubernetes/apps/infrastructure/sso/`): give the Ingress a host under the home domain and annotate it with `traefik.ingress.kubernetes.io/router.middlewares: sso-admins@kubernetescrd`. Every route must be on the home domain (CI: `.github/scripts/check-hosts.py`).

### Ansible Inventory

Separate host groups: `proxmox` (Proxmox host), `k3s_cp` (control plane, `ansible_user: ubuntu`), `k3s_workers` (workers, `ansible_user: ubuntu`).
