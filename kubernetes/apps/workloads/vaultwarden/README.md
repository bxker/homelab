# Vaultwarden

Set the Bitwarden client's self-hosted server to `https://passwords.<home domain>`.
Use Vaultwarden credentials. The separate `vault` address belongs to OpenBao.
Keep the Traefik address private to the LAN and tailnet. This chart relies on the home
domain's wildcard TLS certificate and private routing. It does not filter client IPs.

## Before deployment

1. Generate a long random admin password on a trusted machine. Keep it offline separately
   from your personal vault password. Run the pinned server interactively and enter it twice.

   ```sh
   docker run --rm -it --network none ghcr.io/dani-garcia/vaultwarden:1.38.0@sha256:56a42f2a8c00a9cdc4ba9e4bcbbe752799d2fa602544b380aa487ca1013ff950 /vaultwarden hash
   ```

2. In the OpenBao web UI select **Secrets → secret → Create secret**. Use path
   `vaultwarden`, key `admin_token_hash` and the entire `$argon2id$…` value. Omit the
   quotes and `ADMIN_TOKEN=`. Keep the dollar signs unchanged. No email belongs here.
   Preserve other fields if the path already exists.
3. Verify that your shared sign-in account belongs to the existing SSO admin list.
   External Secrets reads `secret/vaultwarden` before the workload rolls out. A missing
   verifier can block startup. To rotate, update the verifier, wait for Secret sync,
   then restart the Deployment. The running process reads its environment only at startup.

## Before storing passwords

1. Check worker memory, Longhorn space for two replicas of the 2 GiB claim and roughly
   3 GiB of temporary worker disk for a backup. Confirm the Traefik address is unreachable
   from the public internet. Check the certificate on the LAN and tailnet.
2. Keep an independent offline copy of the cluster access details, OpenBao recovery
   material, B2 credentials, restic password and MFA recovery codes. A single Proxmox
   host failure takes both Longhorn replicas offline.
3. Wait for the Vaultwarden and backups Applications to sync. Verify that the certificate
   is trusted and `/alive` answers over HTTPS. Check that a private browser window redirects `/admin` to shared sign-in.
4. Enroll a test account as below, save a dummy entry and attachment, then run
   `vaultwarden-backup` and `vaultwarden-restore-test` in ArgoCD. Confirm the restore
   log and practice opening a restored copy offline before migrating real accounts.

## Enroll accounts

### Invite an SSO admin on the home domain

1. Open `https://passwords.<home domain>/admin`, complete shared sign-in, then enter the
   original admin password. The Vaultwarden admin session lasts ten minutes.
2. Under **Users**, invite the address. No email is sent. Without SMTP the invitation
   does not verify mailbox ownership. Any authorized SSO admin who knows the invited
   address could claim it. Register immediately and remove unused invitations.
3. In the same browser, open `https://passwords.<home domain>/#/register`. Use the
   invited address and a separate master password. Sign out of the admin page.
4. Enable two-step login, store recovery codes offline and verify a new login.

The SSO middleware covers administration and registration. Ordinary Bitwarden clients
keep their native login and sync. Organization invitations and general signups stay off.
The admin UI cannot persist configuration changes to the read-only configuration path.

### Local enrollment for people outside the SSO admin list

Use this only when necessary. This procedure takes the service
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

SMTP, mobile push and remote icon downloads are disabled. The server has
no outbound network permission. Backup pods alone receive B2 credentials and outbound
DNS and HTTPS access. Desktop and mobile clients use native login and sync.

## Data and recovery

One process owns SQLite. Updates stop it before starting a replacement. ArgoCD retains
the PVC on application deletion, but deleting the namespace or PVC can still destroy it.
If a rollout fails, keep the PVC and revert the chart. Check database migration compatibility
before downgrading. See [disaster recovery](../../../../docs/DISASTER-RECOVERY.md#vaultwarden)
for restoring into a fresh volume.
