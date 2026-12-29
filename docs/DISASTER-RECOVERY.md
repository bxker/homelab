# Disaster recovery

How to bring the homelab back (#23). There are two kinds of backup, and each section says which one
it uses:

- **Proxmox Backup Server (PBS):** every night at 02:00 the Proxmox host copies each whole VM to a
  PBS on another machine (`homelab-nightly`, [Step 8 of GETTING-STARTED](GETTING-STARTED.md#step-8-vm-backups-proxmox-backup-server)).
  Kept: 7 daily, 4 weekly and 3 monthly. A restored VM comes back with everything on its disk,
  Longhorn data included.
- **B2:** `infrastructure/backups` encrypts **Actual Budget, Vesta, Vaultwarden, OpenBao and Seafile** with restic every night
  and sends each to its own repository in a Backblaze B2 bucket. This is the copy to use when the
  VMs can't come back. Anything else on a Longhorn volume then comes back empty.

Which section:

- [One VM is lost](#one-vm-is-lost): make a worker again, or restore the VM from PBS.
- [The Proxmox host is lost](#the-proxmox-host-is-lost): reinstall Proxmox VE, then restore the VMs from PBS.
- [The cluster is lost, the Proxmox host is fine](#the-cluster-is-lost-the-proxmox-host-is-fine),
  or PBS can't help: rebuild, then restore the apps from B2.
- [One app's data is lost, the cluster is fine](#one-apps-data-is-lost-the-cluster-is-fine): restore that app from B2.

Every step below is a plan until the owner has run it once: see [Tests](#tests).

## What you need from the password manager

Keep every value here in the password manager, never in this repo. If the server is gone, so is
OpenBao, and with it every `secret/*`.

| What | Used by | Where it comes from |
|---|---|---|
| B2 key ID, application key, endpoint, bucket | reading the copies | `secret/b2` ([backups README](../kubernetes/apps/infrastructure/backups/README.md#setup)) |
| `restic_password` | opening the copies. **Without it nobody can read them** | `secret/b2` |
| OpenBao unseal keys (2 of 3) and root token | `mise run vault-unseal`, `mise run vault-setup`, opening a restored OpenBao | printed once by `mise run vault-init` |
| `secret/*` values (`tailscale`, `seafile`, `grafana`, `signal`, `sso`, `cloudflare`, `b2`, `vaultwarden`) | the apps, through External Secrets | OpenBao. They come back with OpenBao's copy; the password manager is for when that copy can't be opened |
| Proxmox root password | the Proxmox UI, and putting your SSH key on a reinstalled host | set when installing Proxmox VE |
| Proxmox URL, API token, node name | `mise run infra` | `.env` (`PROXMOX_URL`, `PROXMOX_API_TOKEN`, `PROXMOX_NODE`) and `terraform.tfvars` |
| Proxmox Backup Server settings | `mise run configure`, which also adds PBS back to a reinstalled host | `.env` (`PBS_SERVER`, `PBS_DATASTORE`, `PBS_USER`, `PBS_PASSWORD`, `PBS_FINGERPRINT`) |
| SSH keys, private halves too | Terraform logs in to the Proxmox host as root with `~/.ssh/id_ed25519_homelab`; the VMs take `ssh_public_key` from `terraform.tfvars`, and Ansible logs in with its private half. A VM restored from PBS accepts only the old key | your workstation |
| `.env` and `terraform.tfvars` | every `mise` task | your workstation (not in Git): keep a copy of each |
| Terraform state | `mise run infra` | `terraform/terraform.tfstate` on your workstation, until #21 moves it to B2. Copy it after each `mise run infra` |

A copy of OpenBao opens only with the unseal keys it had when it was made. If you ever run
`vault-init` again, keep the old keys for six months: that's how long monthly copies are kept.

## Read the copies from any computer

This needs nothing from the cluster, so it's the first check when something is gone. With restic
installed:

```bash
export AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=… RESTIC_PASSWORD=…
export RESTIC_REPOSITORY=s3:https://<endpoint>/<bucket>/<app>   # <app>: actual, vesta, vaultwarden, openbao or seafile
restic snapshots
```

`<endpoint>` is the value without `https://`, such as `s3.<region>.backblazeb2.com`. Kept: 7 daily,
4 weekly and 6 monthly copies.

**Pick each restore by its snapshot ID**, the newest one from before the loss. Once a rebuilt
cluster's nightly backups run, they add copies of the empty apps, and `latest` becomes one of those.
Finish within a week: `forget --keep-daily 7` then drops the daily copies from before the loss, and
only older weekly and monthly ones are left.

## Three steps every restore uses

**Pause ArgoCD for the app.** ArgoCD undoes any change it doesn't know about, so first stop
app-of-apps (it would put the app's sync back), then the app:

```bash
kubectl -n argocd patch app app-of-apps --type merge -p '{"spec":{"syncPolicy":{"automated":null}}}'
kubectl -n argocd patch app <app> --type merge -p '{"spec":{"syncPolicy":{"automated":null}}}'
```

If `kubectl -n argocd get app <app> -o jsonpath='{.spec.syncPolicy.automated}'` prints something
again a minute later, app-of-apps had a sync running: end it as in
[If app-of-apps looks stuck](GETTING-STARTED.md#if-app-of-apps-looks-stuck), and patch the app again.

**Give the restore the bucket.** In the app's namespace, a Secret only for the restore, typed from
the password manager:

```bash
app=<app>
read -rp 'B2 key ID: ' KEY_ID; read -rsp 'B2 application key: ' KEY; echo
read -rsp 'restic_password: ' PASS; echo
read -rp 'Endpoint (no https://): ' ENDPOINT; read -rp 'Bucket: ' BUCKET
kubectl -n "$app" create secret generic restore-bucket \
  --from-literal=AWS_ACCESS_KEY_ID="$KEY_ID" --from-literal=AWS_SECRET_ACCESS_KEY="$KEY" \
  --from-literal=RESTIC_PASSWORD="$PASS" \
  --from-literal=RESTIC_REPOSITORY="s3:https://$ENDPOINT/$BUCKET/$app"
unset KEY_ID KEY PASS
```

It doesn't wait for OpenBao, so it works for OpenBao too.

**Resume ArgoCD** once the app is back, and once no other app is paused: app-of-apps turns the
sync back on for every app it holds. With Seafile and Vesta both paused, resume after the last one.

```bash
kubectl -n <app> delete pod/restore-<app> secret/restore-bucket
mise run sync   # puts app-of-apps' own sync back; app-of-apps then puts the app's back
kubectl -n argocd get app app-of-apps <app> -o custom-columns=NAME:.metadata.name,AUTO:.spec.syncPolicy.automated
```

Both show `map[prune:true selfHeal:true]` within a few minutes, and ArgoCD scales the app back up.
If you ended app-of-apps' sync while pausing, `mise run sync` doesn't start a new one: once no
other app is paused, run `argocd --core app sync app-of-apps` (namespace set as in
[If app-of-apps looks stuck](GETTING-STARTED.md#if-app-of-apps-looks-stuck)).

Each restore pod below runs restic as root, so the files get back their owners from the copy, and
`--delete` replaces whatever is on the volume with the copy. Check the namespace and the volume
before you apply one.

## One VM is lost

The VMs are `k3s-cp-1` (ID 100), `k3s-worker-1` (101) and `k3s-worker-2` (102). PBS keeps 7 daily
copies, so if a VM runs but is broken, restore it within a week, before its good copies roll off.

Commands with `qm` and `pvesm` run on the Proxmox host as root; the rest on your workstation.

### A worker: make it again

Simpler than a restore, and Longhorn copies its volumes back from the other nodes. First check that
every volume still has a good copy elsewhere: `kubectl -n longhorn-system get volumes.longhorn.io`
shows none `faulted`, and for each volume that shows `unknown` (a detached one), another copy is
good, as in step 2 of [The control plane, or a worker from PBS](#the-control-plane-or-a-worker-from-pbs).
If a volume had its only good copy on that worker,
[restore the worker from PBS](#the-control-plane-or-a-worker-from-pbs) instead.

```bash
qm stop <id>; qm destroy <id>                  # on the host, if the VM is still there
kubectl delete node <name>
mise run infra                                 # creates only what's missing
ssh-keygen -R <ip> -f ansible/known_hosts      # the new VM has new SSH host keys
mise run k3s-install
```

Then check Longhorn as in
[Check that Longhorn can use every node](GETTING-STARTED.md#check-that-longhorn-can-use-every-node),
and wait until `kubectl -n longhorn-system get volumes.longhorn.io` shows every volume `healthy`.
`k3s-install` writes `~/.kube/homelab.yaml` again; that's expected.

### The control plane, or a worker from PBS

The control plane holds the cluster's database (etcd), so it can't be made again without rebuilding
the cluster: restore it from PBS. In the UI that's PBS storage → Backups → pick the VM and the night
→ Restore. Or on the host:

```bash
pvesm list pbs --vmid <id>                      # its backups, newest last: pbs:backup/vm/<id>/<time>
qm stop <id>                                    # only if the broken VM still runs
qmrestore pbs:backup/vm/<id>/<time> <id> --force
qm start <id>
```

`--force` replaces the VM with that ID. The restored VM keeps its IP, MAC address and SSH host keys,
so Terraform's state and `ansible/known_hosts` still match it.

Then:

1. `kubectl get nodes` shows the node Ready again.
2. **Drop the restored node's Longhorn copies.** They're from the night of the backup, and Longhorn
   goes by its own records, not by which copy is newer, so it can keep an old one as healthy. For
   each copy on the node, look at its volume's other copies, and delete the restored one only where
   another is good (Longhorn then makes a new one from it):

   ```bash
   kubectl -n longhorn-system get replicas.longhorn.io -l longhornnode=<name> \
     -o custom-columns=NAME:.metadata.name,VOLUME:.spec.volumeName
   kubectl -n longhorn-system get replicas.longhorn.io -l longhornvolume=<volume> \
     -o custom-columns=NAME:.metadata.name,NODE:.spec.nodeID,HEALTHY:.spec.healthyAt,FAILED:.spec.failedAt
   kubectl -n longhorn-system get engines.longhorn.io -l longhornvolume=<volume> \
     -o jsonpath='{.items[*].status.replicaModeMap}'                  # attached volumes only
   kubectl -n longhorn-system delete replicas.longhorn.io <replica>
   ```

   Another copy is good when its `HEALTHY` is set, its `FAILED` is empty and, for an attached
   volume, the engine lists it as `RW`. If no other copy is good, keep the restored one. After a
   control-plane restore, go by the engine's list: the replica records are a day old too. Wait
   until `kubectl -n longhorn-system get volumes.longhorn.io` shows every volume `healthy`.
3. **The control plane only:** all of Kubernetes goes back to the night of the backup. ArgoCD puts
   back what's in Git, but a volume made after the backup is no longer known, and Longhorn's records
   are a day old too. If Vesta, OpenBao or Seafile look older than they should, restore that app
   from B2 ([One app's data is lost](#one-apps-data-is-lost-the-cluster-is-fine)). etcd's own
   snapshots (#20) will make this step smaller.
4. If OpenBao's pod restarted, it's sealed again: `mise run vault-unseal`.
5. `mise run infra-plan` shows nothing to destroy or replace.

## The Proxmox host is lost

Everything on the host's disk is gone: the VMs, their Longhorn data and the Proxmox settings. PBS is
on another machine, so the VMs come back from there.

1. Install Proxmox VE on the new or repaired machine as in
   [Step 1 of GETTING-STARTED](GETTING-STARTED.md#step-1-install-proxmox-ve), with the **same
   IP address, node name** (`PROXMOX_NODE`), **time zone, network bridge** (`network_bridge`,
   `vmbr0`) **and filesystem** (`storage_pool` in `terraform.tfvars`: `local-lvm` for ext4,
   `local-zfs` for ZFS). The VMs' settings and Terraform's state expect them. Today's installer is
   Proxmox VE 9 (version 8 is no longer supported), and `mise run configure` only knows version 8's
   package sources, so step 4 adds PBS by hand.
2. Make a new API token ([Step 2](GETTING-STARTED.md#step-2-create-api-token-for-terraform)) and put
   it in `.env` and `terraform.tfvars`: the old one went with the host.
3. The host has new SSH host keys. Forget the old ones, and put your key back on it (the one
   Terraform uses, and the one Ansible logs in to the host with, if that's another):

   ```bash
   ssh-keygen -R <proxmox ip>
   ssh-keygen -R <proxmox ip> -f ansible/known_hosts
   ssh-copy-id -i ~/.ssh/id_ed25519_homelab root@<proxmox ip>
   ```

4. Add the PBS storage (`pbs`) and the nightly job back. On the host, with the values from `.env`
   (what `mise run configure` does on Proxmox VE 8):

   ```bash
   pvesm add pbs pbs --server <PBS_SERVER> --datastore <PBS_DATASTORE> --username <PBS_USER> \
     --fingerprint <PBS_FINGERPRINT> --content backup
   read -rsp 'PBS_PASSWORD: ' PW; echo
   mkdir -p /etc/pve/priv/storage
   (umask 077 && printf '%s\n' "$PW" > /etc/pve/priv/storage/pbs.pw); unset PW
   pvesh create /cluster/backup --id homelab-nightly --schedule 02:00 --storage pbs --all 1 \
     --mode snapshot --prune-backups keep-daily=7,keep-weekly=4,keep-monthly=3
   ```

   Until #34 makes `configure` work on Proxmox VE 9, do the rest of it by hand: in the UI, Updates →
   Repositories, disable the enterprise sources and add No-Subscription (otherwise the host gets no
   updates), and turn off SSH password logins (your key is already on the host from step 3):

   ```bash
   echo 'PasswordAuthentication no' > /etc/ssh/sshd_config.d/10-no-passwords.conf
   sshd -t && systemctl reload ssh
   ```

5. Restore the VMs, control plane first, as in
   [The control plane, or a worker from PBS](#the-control-plane-or-a-worker-from-pbs):
   `pvesm list pbs`, then `qmrestore` and `qm start` for 100, then 101 and 102. Take the same night
   for all three.
6. `kubectl get nodes` shows three Ready nodes.
7. The nightly job copies the VMs one after another, by ID and minutes apart, so the three disks
   don't quite match. Right away, for each volume keep one copy and delete the others: keep the one
   on the node with the highest VM ID (102, then 101, then 100), which was copied last, unless that
   copy isn't good (step 2's test). List and delete them as in step 2 of
   [The control plane, or a worker from PBS](#the-control-plane-or-a-worker-from-pbs). If Vesta,
   OpenBao or Seafile still look wrong, restore that app from B2.
8. `mise run vault-unseal`: OpenBao starts sealed.
9. `mise run status` shows every ArgoCD app Synced and Healthy, and
   `kubectl -n longhorn-system get volumes.longhorn.io` every volume `healthy`.
10. `mise run infra-plan` should only add the Ubuntu image back to the `local` storage, which a new
    VM needs. If it wants to destroy or replace a VM, don't apply it: the restored VMs and the state
    differ, and that needs a look first.

If PBS has no usable backup, or is gone too: clear the three VMs' old SSH host keys, run
`mise run cluster` on the new host, then follow
[The cluster is lost](#the-cluster-is-lost-the-proxmox-host-is-fine) from `mise run gitops` in its
step 1:

```bash
mise exec -- sh -c 'for ip in "$CP_IP" "$W1_IP" "$W2_IP"; do ssh-keygen -R "$ip" -f ansible/known_hosts; done'
```

If your workstation is gone with Terraform's state, `mise run infra` can't see the restored VMs
until #21 is done.

## The cluster is lost, the Proxmox host is fine

Order: OpenBao first (the other apps need its secrets), then Seafile, Vesta, Vaultwarden and Actual Budget.

1. Rebuild: `mise run rebuild` destroys what's left of the VMs and makes new ones. If the VMs are
   already gone, clear their old SSH host keys (the command at the end of
   [The Proxmox host is lost](#the-proxmox-host-is-lost)) and run `mise run cluster` instead.
   Then `mise run gitops`.
2. Wait for app-of-apps to reach OpenBao (wave 4, after Longhorn in wave 3):
   `kubectl -n openbao get pod openbao-0` shows it Running, sealed.
   **Don't run `mise run vault-init`**, unless [OpenBao's copy can't be opened](#openbao).
3. [Restore OpenBao](#openbao).
4. Once you resume ArgoCD, External Secrets (wave 5) syncs by itself and the later waves follow.
   `kubectl get externalsecret -A` shows every one `SecretSynced`.
5. Apply the `backups` app yourself, so Vesta's restore can reach B2 through its `backup-egress`
   NetworkPolicy. app-of-apps holds it (wave 11) behind Vesta, which can't start yet (see [Vesta](#vesta)):

   ```bash
   kubectl apply -f kubernetes/apps/infrastructure/backups/application.yaml
   kubectl -n vesta get networkpolicy backup-egress    # exists once it has synced
   ```

   Don't sync app-of-apps by hand while Vesta is paused: that puts Vesta's Application back, with
   its auto-sync on.
6. [Restore Seafile](#seafile), [Vesta](#vesta), [Vaultwarden](#vaultwarden) and [Actual Budget](#actual-budget). They don't depend on each other.
7. The next night, check that each `<app>-backup` log ends with `RESULT: <app> is backed up`.

## One app's data is lost, the cluster is fine

- **Vesta:** first try its own nightly backups on the `vesta-backups` volume: set `restore` in
  `workloads/vesta/values.yaml` ([its README](../kubernetes/apps/workloads/vesta/README.md)). Only if
  that volume is lost too, [restore it from B2](#vesta).
- **Vaultwarden:** [restore into a fresh volume](#vaultwarden).
- **Actual Budget:** [the steps below](#actual-budget).
- **OpenBao** or **Seafile:** the same steps as below. The restore replaces what's on the volume.
  On the same cluster OpenBao doesn't need `mise run vault-setup` again (running it is harmless).

## OpenBao

1. Pause ArgoCD for `openbao` and give the restore the bucket (`app=openbao`), as above.
2. Stop OpenBao, so its volume is free:

   ```bash
   kubectl -n openbao scale statefulset openbao --replicas=0
   kubectl -n openbao wait --for=delete pod/openbao-0 --timeout=5m
   ```

3. Restore the copy onto its volume, `data-openbao-0` (the copy's `data/bao` is all of
   `/openbao/data`). Put the snapshot ID in `SNAPSHOT`:

   ```bash
   kubectl apply -f - <<'EOF'
   apiVersion: v1
   kind: Pod
   metadata:
     name: restore-openbao
     namespace: openbao
     labels: { app: backup }
   spec:
     restartPolicy: Never
     containers:
       - name: restore
         image: restic/restic:0.20.0
         command: ["sh", "-c", 'restic restore "$SNAPSHOT:/data/bao" --target /target --delete && echo "RESULT: restored"']
         envFrom: [{ secretRef: { name: restore-bucket } }]
         env:
           - { name: SNAPSHOT, value: "<snapshot ID>" }
           - { name: RESTIC_CACHE_DIR, value: /tmp/cache }
         volumeMounts: [{ name: target, mountPath: /target }]
     volumes:
       - { name: target, persistentVolumeClaim: { claimName: data-openbao-0 } }
   EOF
   kubectl -n openbao logs -f restore-openbao    # ends with RESULT: restored
   ```

4. Start it, and open it with the **old** keys and root token:

   ```bash
   kubectl -n openbao scale statefulset openbao --replicas=1
   mise run vault-unseal   # its status shows Initialized true, Sealed false
   mise run vault-setup
   ```

   `vault-setup` is needed again: the copy still holds the old cluster's CA and token, so External
   Secrets can't sign in to OpenBao until it runs.
5. Resume ArgoCD for `openbao`.

**If OpenBao's copy can't be opened** (no copy, or no keys for it), start a new OpenBao instead and
type the secrets back in from the password manager: in step 2 of the rebuild, run
`mise run vault-init` (save the new keys and root token), `mise run vault-unseal` and
`mise run vault-setup`. Then `mise run vault-write` and put back every `secret/*` from
[the table](#what-you-need-from-the-password-manager), as in
[Step 6 of GETTING-STARTED](GETTING-STARTED.md#step-6-bootstrap-openbao-secrets-manager).

## Seafile

1. Pause ArgoCD for `seafile` and give the restore the bucket (`app=seafile`), as above.
2. Stop Seafile itself, so its volume is free. MariaDB keeps running: the database copy goes into it.
   `kubectl -n seafile get deploy,statefulset` lists `seafile` next to `seafile-mariadb` and
   `seafile-memcached`:

   ```bash
   kubectl -n seafile scale deployment/seafile --replicas=0
   kubectl -n seafile wait --for=delete pod -l app=seafile --timeout=5m
   ```

3. Restore the files onto `seafile-data` (the copy's `data/files` is all of `/shared`), and load the
   database copy (`data/database/all.sql`, every database) into `seafile-mariadb`. Its root password
   is the one from before, since it came back with OpenBao:

   ```bash
   kubectl apply -f - <<'EOF'
   apiVersion: v1
   kind: Pod
   metadata:
     name: restore-seafile
     namespace: seafile
     labels: { app: backup }
   spec:
     restartPolicy: Never
     initContainers:
       - name: fetch
         image: restic/restic:0.20.0
         command: ["sh", "-c", 'restic restore "$SNAPSHOT:/data/files" --target /target --delete && restic restore "$SNAPSHOT:/data/database" --target /database']
         envFrom: [{ secretRef: { name: restore-bucket } }]
         env:
           - { name: SNAPSHOT, value: "<snapshot ID>" }
           - { name: RESTIC_CACHE_DIR, value: /tmp/cache }
         volumeMounts: [{ name: target, mountPath: /target }, { name: database, mountPath: /database }]
     containers:
       - name: load
         image: mariadb:11.4
         command: ["bash", "-c", 'mariadb -h seafile-mariadb -uroot < /database/all.sql && mariadb -h seafile-mariadb -uroot -e "FLUSH PRIVILEGES" && echo "RESULT: restored"']
         env:
           - name: MYSQL_PWD
             valueFrom: { secretKeyRef: { name: seafile-mariadb-secret, key: MARIADB_ROOT_PASSWORD } }
         volumeMounts: [{ name: database, mountPath: /database }]
     volumes:
       - { name: target, persistentVolumeClaim: { claimName: seafile-data } }
       - { name: database, emptyDir: {} }
   EOF
   kubectl -n seafile logs -f restore-seafile -c fetch
   kubectl -n seafile logs -f restore-seafile -c load    # ends with RESULT: restored
   ```

4. Empty the cache, which still holds what the fresh Seafile saw:
   `kubectl -n seafile rollout restart deployment/seafile-memcached`.
5. Resume ArgoCD for `seafile`, then sign in at `https://files.<home domain>` and open a library.

## Vaultwarden

Keep the recovery credentials and MFA codes offline outside Vaultwarden. Use the
[restic instructions](../kubernetes/apps/infrastructure/backups/README.md#restore-for-real)
with the vaultwarden repository and a known good snapshot ID instead of latest.

1. Pause ArgoCD for Vaultwarden and backups. Suspend the Vaultwarden backup CronJob,
   wait for running jobs to finish and scale the deployment to zero. Preserve the old
   volume and note its claim name. Do not overlay a live database or reuse old WAL files.
2. Restore into a private empty directory. Check the snapshot with
   `python3 kubernetes/apps/infrastructure/backups/files/snapshot.py --verify` in a
   disposable environment with the restore root mounted read-only at `/restore`.
3. Create a new Longhorn claim in the same namespace. Using a temporary offline pod,
   copy the contents of `restored/data/vaultwarden/` to the root of the new claim,
   owned by UID and GID 1000. Remove the temporary pod before starting the server.
4. With auto-sync still paused, point the deployment at the new claim, keep enrollment
   off and start one replica. Check login, decryption, attachment download and client sync.
   On failure stop the pod and reattach the original claim. On success update the claim
   in Git for both the workload and backup job before resuming reconciliation and backups.
   Run a new backup and restore test. Protect and retire temporary copies securely.

## Actual Budget

The copy holds Actual's whole `/data`. It starts by itself on an empty volume, so the restore
replaces what that fresh start wrote. Use the
[restic instructions](../kubernetes/apps/infrastructure/backups/README.md#restore-for-real) with the
`actual` repository.

1. Pause ArgoCD for `actual` and `backups`, suspend `actual-backup` and scale the Deployment to zero:
   `kubectl -n actual scale deployment/actual --replicas=0`.
2. Check the copy: `python3 kubernetes/apps/infrastructure/backups/files/snapshot-actual.py --verify`
   with the restored folder at `/restore` (it ends with `budgets: <how many>`).
3. With a temporary pod that mounts `actual-data`, empty the volume and copy in the contents of
   `restored/data/actual/` (`server-files/`, `user-files/`, `.migrate`), owned by UID and GID 1001.
   Remove the pod.
4. Scale back to one replica and resume ArgoCD. Sign in at `https://budget.<home domain>` with the
   server password the copy was made with, and open each budget. A device that still has a newer
   local copy may offer to upload it: accept only if that copy is the one you trust.

## Vesta

The copy holds the `vesta-backups` volume: Vesta's nightly archives and every photo. Vesta then puts
one archive back itself, as its README describes.

On a rebuilt cluster Vesta doesn't start on its own yet: until the move from `pino` is finished, its
`fetch-old-data` step waits for the old volumes whenever `vesta-data` has no `accounts.json`. So the
restore also puts the newest archive's `accounts.json` there. Vesta's own restore then replaces it
with the whole archive.

1. Pause ArgoCD for `vesta` and give the restore the bucket (`app=vesta`), as above.
2. Stop Vesta: `kubectl -n vesta scale deployment vesta --replicas=0`, then
   `kubectl -n vesta wait --for=delete pod -l app=vesta --timeout=5m`.
3. Restore. The pod is labelled `app: backup`, so the backups app's NetworkPolicy lets it reach B2:

   ```bash
   kubectl apply -f - <<'EOF'
   apiVersion: v1
   kind: Pod
   metadata:
     name: restore-vesta
     namespace: vesta
     labels: { app: backup }
   spec:
     restartPolicy: Never
     containers:
       - name: restore
         image: restic/restic:0.20.0
         command:
           - sh
           - -c
           - |
             set -eu
             restic restore "$SNAPSHOT:/data/backups" --target /backups --delete
             newest=$(ls /backups/vesta-????-??-??.tar.gz | tail -n 1)
             if [ ! -e /data/accounts.json ]; then
               mkdir /tmp/newest
               tar -xzf "$newest" -C /tmp/newest
               cp /tmp/newest/accounts.json /data/accounts.json
               chown 1000:1000 /data/accounts.json
             fi
             name=${newest##*/vesta-}
             echo "RESULT: restored. In values.yaml: restore: \"${name%.tar.gz}\""
         envFrom: [{ secretRef: { name: restore-bucket } }]
         env:
           - { name: SNAPSHOT, value: "<snapshot ID>" }
           - { name: RESTIC_CACHE_DIR, value: /tmp/cache }
         volumeMounts: [{ name: backups, mountPath: /backups }, { name: data, mountPath: /data }]
     volumes:
       - { name: backups, persistentVolumeClaim: { claimName: vesta-backups } }
       - { name: data, persistentVolumeClaim: { claimName: vesta-data } }
   EOF
   kubectl -n vesta logs -f restore-vesta
   ```

4. Set `restore` in `kubernetes/apps/workloads/vesta/values.yaml` to the value the log ends with, and
   merge. ArgoCD is still paused for Vesta, so nothing deploys yet.
5. Resume ArgoCD for `vesta`. Vesta starts, backs up what's there first, and puts the archive back.
   Sign in at `https://vesta.<home domain>`, then set `restore` back to `""` and merge.

## Tests

Every three months:

- [ ] On the Proxmox host, `pvesm list pbs --vmid 100` (and 101, 102) ends with last night's backup.
- [ ] In ArgoCD, open the `backups` app and run each `<app>-restore-test` CronJob (**Create Job** in
      its menu, or `kubectl -n <app> create job --from=cronjob/<app>-restore-test <app>-restore-test-$(date +%F)`).
      Each log ends with `RESULT: … can be restored`.
- [ ] From a computer outside the cluster, `restic snapshots` works for all four repositories with
      the values from the password manager.
- [ ] The password manager still holds everything in [the table](#what-you-need-from-the-password-manager),
      and the unseal keys open OpenBao today.
- [ ] Once a year, or after a change to this guide: restore one app for real, as above, and fix
      whatever step didn't match.

The restore tests can't open OpenBao's copy (that needs the unseal keys) and check Seafile's files
without unpacking them, so only a real restore proves those.

| Date | What was tested | Result |
|---|---|---|
| 2026-12-26 | `pvesm list pbs` ends with last night's backup for VMs 100, 101 and 102; `<app>-restore-test` jobs for vesta, vaultwarden, openbao and seafile | All passed. Not done: `restic snapshots` from outside, the password manager and unseal keys, restoring one app for real (yearly) |

## Later

These change the steps above once they're done: etcd snapshots to B2 (#20), Terraform state and the
CA key in B2 (#21), and OpenBao unsealing itself (#32).
