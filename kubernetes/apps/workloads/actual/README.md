# Actual Budget

[Actual Budget](https://actualbudget.org)'s server (`actual-server`), at `https://budget.<home domain>`.
The name is `host` in `values.yaml`; change it there only.

It is private: names under the home domain point to Traefik's Tailscale address, so it opens on
the LAN and the tailnet, never from the internet. Two sign-ins guard it, in this order:

1. The shared sign-in (oauth2-proxy and Dex, `infrastructure/sso`). Only the emails in `admins`
   (OpenBao `secret/sso`) get past it. To let someone else use Actual, add their email there.
2. Actual's own server password. Nothing stores it in Git or OpenBao.

## First visit

1. Wait for the `actual` and `backups` Applications to sync.
2. Open `https://budget.<home domain>` with Tailscale on, and sign in with GitHub or Google.
3. Actual asks for a new server password. Use a long one, and save it in your password manager.
   Until this step anyone on the `admins` list who opens the page could set it.
4. Create a budget, or import one (Actual, YNAB 4, nYNAB). Each device that opens it keeps its own
   copy and syncs through the server.
5. In ArgoCD run `actual-backup`, then `actual-restore-test`: its log ends with
   `RESULT: actual can be restored: … budgets: <how many>`.

## What's on the volume

`actual-data` (2 GiB Longhorn, kept if the app is deleted) holds `server-files/account.sqlite`
(password hash, sessions, the list of budgets) and `user-files/`: each budget as
`file-<id>.blob`, and its recent changes as `group-<id>.sqlite`. The nightly backup copies the
databases with SQLite's backup API while the server runs (`backups/files/snapshot-actual.py`).
With end-to-end encryption turned on in Actual, the budget files are encrypted again with your
encryption password; keep that one in the password manager too, or the restored budgets won't open.

## Not set up

- **Bank sync** (GoCardless, SimpleFIN, Pluggy): the NetworkPolicy allows no traffic out. To use
  it, add an egress rule for DNS and https to the internet, like Vesta's `vesta-egress`.
- **Signing in to Actual through Dex** (OpenID) instead of its own password: needs a Dex client.
