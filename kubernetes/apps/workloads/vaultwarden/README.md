# Vaultwarden

Set the Bitwarden client's self-hosted server to `https://passwords.<home domain>`.
Use Vaultwarden credentials. The separate `vault` address belongs to OpenBao.
Keep the Traefik address private to the LAN and tailnet. This chart relies on the home
domain's wildcard TLS certificate and private routing. It does not filter client IPs.

## Before storing passwords

1. Check worker memory, Longhorn space for two replicas of the 2 GiB claim and roughly
   3 GiB of temporary worker disk for a backup. Confirm the Traefik address is unreachable
   from the public internet. Check the certificate on the LAN and tailnet.
2. Keep an independent offline copy of the cluster access details, OpenBao recovery
   material, B2 credentials, restic password and MFA recovery codes. A single Proxmox
   host failure takes both Longhorn replicas offline.
3. Wait for the Vaultwarden and backups Applications to sync. Verify that the certificate
   is trusted and `/alive` answers over HTTPS. Confirm the admin page and signups are disabled.
4. Enroll a test account as below, save a dummy entry and attachment, then run
   `vaultwarden-backup` and `vaultwarden-restore-test` in ArgoCD. Confirm the restore
   log and practice opening a restored copy offline before migrating real accounts.

## Enroll accounts

Registration and invitations are closed by default. This procedure takes the service
offline for existing users. Use a trusted workstation with Kubernetes port-forward access.

1. Set `enrollment: true` in this chart's values through GitOps. Wait for the new pod
   and confirm the Service has no endpoints and the usual address no longer serves
   the application. The Service and the Traefik allow rule select only normal pods.
2. Run `kubectl -n vaultwarden port-forward --address 127.0.0.1 deployment/vaultwarden 8080:8080`.
   On that workstation, visit `http://localhost:8080` to register. Never share the tunnel.
3. Stop the tunnel. Return `enrollment` to `false` through GitOps immediately, including
   after failed enrollment. Confirm the normal address works and registration is closed.
4. Enable two-step login on each account at the HTTPS address and store recovery codes
   offline. Verify a fresh sign-in. MFA is a household procedure, not enforced by this chart.

No SMTP, mobile push, remote icon downloads or admin token is configured. The server has
no outbound network permission. Backup pods alone receive B2 credentials and outbound
DNS and HTTPS access. Desktop and mobile clients use native login and sync.

## Data and recovery

One process owns SQLite. Updates stop it before starting a replacement. ArgoCD retains
the PVC on application deletion, but deleting the namespace or PVC can still destroy it.
If a rollout fails, keep the PVC and revert the chart. Check database migration compatibility
before downgrading. See [disaster recovery](../../../../docs/DISASTER-RECOVERY.md#vaultwarden)
for restoring into a fresh volume.
