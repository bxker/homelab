# Sure

[Sure](https://github.com/we-promise/sure) (the community fork of Maybe Finance, AGPLv3) at
`https://finance.<home domain>`: accounts, budgets and transactions, with bank sync through
[SimpleFIN](https://www.simplefin.org). The name is `host` in `values.yaml`; change it there only.

It is private: names under the home domain point to Traefik's Tailscale address, so it opens on the
LAN and the tailnet, never from the internet. The shared sign-in (oauth2-proxy, only the emails in
`admins`) comes first, then Sure's own accounts.

What runs: `sure-web` (Rails), `sure-worker` (Sidekiq: syncs, imports), `sure-postgres` (PostgreSQL
18, 2 GiB Longhorn) and `sure-redis` (the job queue, in memory only). Uploads such as CSV imports go on
`sure-storage` (1 GiB). Both volumes are kept if the app is deleted. Out: DNS and https to public
addresses only, for SimpleFIN and Sure's other providers; nothing on the LAN.

## Before the first sync

1. Make two long random values on a trusted computer: `openssl rand -hex 64` and `openssl rand -hex 32`.
2. In OpenBao, save `secret/sure`:

   | Key | Value |
   |---|---|
   | `secret_key_base` | the first value |
   | `postgres_password` | the second value |

   Save both in your password manager too. `secret_key_base` derives the keys that encrypt what Sure
   keeps of SimpleFIN: never change it, and without it a restored copy can't use its connections.
3. Wait for the `sure` and `backups` Applications to sync. The first start sets up the database,
   which takes a minute or two.
4. Open `https://finance.<home domain>` with Tailscale on, sign in through the shared sign-in, and
   create your Sure account (Sign up). Others join by invitation from Settings, and need to be on
   the `admins` list to get past the shared sign-in.
5. In ArgoCD run `sure-backup`, then `sure-restore-test`: its log ends with
   `RESULT: sure can be restored: …`.

## Connect SimpleFIN

1. At SimpleFIN Bridge, connect your banks and create a **setup token**.
2. In Sure, under Settings (Bank sync), choose SimpleFIN and paste the setup token.

The setup token works once: Sure claims it, gets an access URL in return, and keeps that in its
database, encrypted. So there is nothing to put in OpenBao or an ExternalSecret: Sure has no setting
for it, and a used token is worthless. Never commit either. To reconnect, make a new setup token and
paste it the same way.

## Backups

Nightly at 5:15, `infrastructure/backups` dumps the database with `pg_dump` and copies it and the
uploads to B2 (restic, encrypted). Restore steps: [docs/DISASTER-RECOVERY.md](../../../../docs/DISASTER-RECOVERY.md#sure).
The PostgreSQL image here and `postgresImage` in `backups/values.yaml` must stay the same version.
