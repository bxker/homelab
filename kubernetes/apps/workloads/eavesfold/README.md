# Eavesfold Home

Shared household organizer (calendar, tasks, lists, house jobs, bills, projects, trips,
meals, goals, pages). Served on the tailnet only, at `http://eavesfold` (its own
Tailscale device) and at `http://10.43.0.80` (through the subnet router, which
advertises just that address; approve the route in the Tailscale admin console),
and at `http://192.168.1.202` on the home LAN, which tailnet devices also reach
through the subnet router's existing 192.168.1.0/24 route.

- `files/`: the app's own files, unchanged from the Claude artifact, plus
  `server.js` (static files, a JSON document store on `/data`, live updates over SSE,
  photo uploads) and `claude-shim.js` (stands in for the artifact runtime the app calls
  through `claude.use`). The server adds the shim in front of the app's scripts.
- Shipped as the ConfigMap `eavesfold-files` and run with `node /app/server.js` on the
  official node image: nothing to build. Editing anything in `files/` restarts the pod.
- Data: `/data/db.json` and `/data/assets/` on the `eavesfold-data` Longhorn volume,
  which ArgoCD never prunes or deletes. Back it up with a Longhorn recurring snapshot or backup.
- Access: no login. The NetworkPolicy lets only the Tailscale operator's proxy in, so
  anyone on the tailnet can use it and nothing on the LAN or in the cluster can.
  Each person taps "This is me" once per device (Family & settings), since there is no
  identity here.

## Moving data in from the artifact

The store only accepts an import while it is empty (add `?replace=1` to overwrite).
Never commit the data file: this repo is public.

```sh
curl -X POST http://eavesfold/api/db/import --data-binary @eavesfold-data.json
```

It also takes the app's own "Full backup (.json)" from Family & settings.
Photos uploaded in the artifact don't move; add them again.

## Updating the app

Copy the artifact's files over `files/` (keep `server.js` and `claude-shim.js`),
commit, and ArgoCD rolls it out.
