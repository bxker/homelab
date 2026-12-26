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
3. For each node in the order above:
   ```sh
   kubectl drain <node> --ignore-daemonsets --delete-emptydir-data --timeout=10m
   cd terraform
   tofu plan -target='<target>' -out=tfplan   # must say 1 to change, 0 to add, 0 to destroy
   tofu apply tfplan && rm tfplan              # the provider reboots this VM and waits for it
   kubectl wait --for=condition=Ready node/<node> --timeout=10m
   kubectl uncordon <node>
   ```
   `-target` skips the guard in `mise run infra`, so read that plan before applying it. Then,
   before the next node:
   - On the Proxmox host, `qm pending <id>` lists nothing pending (if it does, shut the VM down
     and start it from Proxmox) and `qm config <id>` shows the new values.
   - Every attached Longhorn volume is `healthy`:
     `kubectl -n longhorn-system get volumes.longhorn.io`.
   - openbao-0 is Ready (`kubectl -n openbao get pod openbao-0`); if not, `mise run vault-unseal`.
4. `mise run infra-plan` shows no changes.
