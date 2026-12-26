# terraform

Creates the three k3s VMs on Proxmox (`k3s-vms.tf`). Run it through `mise run infra-plan` and
`mise run infra`; settings go in `terraform.tfvars` (gitignored, see `terraform.tfvars.example`).

## Changing a running VM's hardware

The bpg/proxmox provider applies most hardware changes in place (`memory`, `cpu`,
`scsi_hardware`, ...), then **reboots the VM itself**. `tofu apply` updates VMs in parallel, so
`mise run infra` (and `cluster`, `all`) would reboot every changed VM at once: the API goes down,
both workers and every Longhorn replica with it, and openbao-0 comes back sealed. `mise run infra`
asks first when a plan destroys or replaces something, or updates more than one VM in place.

So when a plan updates more than one VM in place, roll it one VM at a time, as
`ansible/playbooks/k3s-upgrade.yml` does: control plane first, then each worker.

| Node | Target | Proxmox VM id |
|---|---|---|
| k3s-cp-1 | `proxmox_virtual_environment_vm.k3s_cp` | 100 |
| k3s-worker-1 | `proxmox_virtual_environment_vm.k3s_workers[0]` | 101 |
| k3s-worker-2 | `proxmox_virtual_environment_vm.k3s_workers[1]` | 102 |

1. Optional, on k3s-cp-1: `sudo k3s etcd-snapshot save`.
2. `mise run infra-plan` to see the whole change. Stop if any VM shows "must be replaced" or
   "destroy".
3. For each node in the order above, from the repo root in a shell where mise is active
   (`eval "$(mise activate bash)"` or your shell's equivalent), so `kubectl` reads
   `~/.kube/homelab.yaml` and `tofu` is the pinned version:
   ```sh
   node=k3s-cp-1 target='proxmox_virtual_environment_vm.k3s_cp'   # then the next row
   boot=$(kubectl get node "$node" -o jsonpath='{.status.nodeInfo.bootID}')
   kubectl drain "$node" --ignore-daemonsets --delete-emptydir-data --timeout=10m
   tofu -chdir=terraform plan -target="$target" -out=tfplan   # must say 1 to change, 0 to add, 0 to destroy
   tofu -chdir=terraform apply tfplan && rm terraform/tfplan  # the provider reboots this VM and waits for it
   # Wait until the node has rebooted (new boot ID) and is Ready; the API may refuse
   # connections for a while after the control plane restarts.
   until b=$(kubectl get node "$node" -o jsonpath='{.status.nodeInfo.bootID}' 2>/dev/null) &&
     [ -n "$b" ] && [ "$b" != "$boot" ] &&
     kubectl wait --for=condition=Ready node/"$node" --timeout=1m; do sleep 10; done
   kubectl uncordon "$node"
   ```
   `-target` skips the guard in `mise run infra`, so read that plan before applying it. Then,
   before the next node:
   - On the Proxmox host, `qm pending <id>` lists nothing pending (if it does, shut the VM down
     and start it from Proxmox) and `qm config <id>` shows the new values.
   - Every attached Longhorn volume is `healthy`:
     `kubectl -n longhorn-system get volumes.longhorn.io`.
   - openbao-0 is Ready (`kubectl -n openbao get pod openbao-0`); if not, `mise run vault-unseal`.
4. `mise run infra-plan` shows no changes.
