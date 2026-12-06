#!/usr/bin/env bash
# Run ON THE PROXMOX HOST, once. Creates the GitOps runner LXC (Debian 13) that runs
# OpenTofu/talosctl/helm against this host and reconciles it from Git.
#
#   bootstrap/create-runner.sh                 # defaults below, override via env
#   CTID=110 CT_IP=192.168.1.160 bootstrap/create-runner.sh
#
# Re-running is safe: an existing CT is left alone and only the setup is repeated.
set -euo pipefail

CTID="${CTID:-110}"
CT_IP="${CT_IP:-192.168.1.160}"
CT_GW="${CT_GW:-192.168.1.1}"
CT_BRIDGE="${CT_BRIDGE:-vmbr0}"
CT_STORAGE="${CT_STORAGE:-local-lvm}"
CT_TEMPLATE="${CT_TEMPLATE:-local:vztmpl/debian-13-standard_13.6-1_amd64.tar.zst}"
TOKEN_USER="${TOKEN_USER:-root@pam}"
TOKEN_ID="${TOKEN_ID:-gitops}"
PVE_NODE="${PVE_NODE:-$(hostname)}"
PVE_URL="${PVE_URL:-https://$(hostname -I | awk '{print $1}'):8006}"
export HOMELAB_BRANCH="${HOMELAB_BRANCH:-main}"
command -v jq >/dev/null || { echo "jq is required: apt install jq" >&2; exit 1; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"

if ! pct status "$CTID" >/dev/null 2>&1; then
  [ -f "/var/lib/vz/template/cache/${CT_TEMPLATE##*/}" ] || pveam download "${CT_TEMPLATE%%:*}" "${CT_TEMPLATE##*/}"
  # Root login by key only: the host's own authorized keys.
  install -m 600 /root/.ssh/authorized_keys /tmp/runner-authorized_keys
  pct create "$CTID" "$CT_TEMPLATE" \
    --hostname gitops-runner --unprivileged 1 --features nesting=1 \
    --cores 2 --memory 2048 --swap 512 --rootfs "$CT_STORAGE:16" \
    --net0 "name=eth0,bridge=$CT_BRIDGE,ip=$CT_IP/24,gw=$CT_GW" \
    --nameserver 1.1.1.1 --onboot 1 --tags gitops \
    --ssh-public-keys /tmp/runner-authorized_keys
  rm -f /tmp/runner-authorized_keys
  pct start "$CTID"
fi
pct status "$CTID" | grep -q running || pct start "$CTID"
for _ in $(seq 1 30); do pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break; sleep 2; done

# Seed the checkout from this working copy so unpushed work is deployable.
tar -C "$SRC" --exclude=terraform/.terraform --exclude=terraform/\*.tfstate\* -cf - . \
  | pct exec "$CTID" -- sh -c 'rm -rf /opt/homelab-seed && mkdir -p /opt/homelab-seed && tar -C /opt/homelab-seed -xf -'

pct push "$CTID" "$SRC/bootstrap/runner-setup.sh" /root/runner-setup.sh --perms 0755
pct exec "$CTID" -- env HOMELAB_BRANCH="$HOMELAB_BRANCH" /root/runner-setup.sh

# The provider SSHes to this host as root (disk import). Authorize the runner's key.
pub=$(pct exec "$CTID" -- cat /root/.ssh/id_ed25519_homelab.pub)
grep -qF "${pub%% gitops-runner*}" /root/.ssh/authorized_keys || echo "$pub" >> /root/.ssh/authorized_keys

# Env file last, so the agent VMs' SSH keys include the runner's own key.
# Proxmox API token for the provider. Its secret is shown once, so it is written
# straight into the runner's env file and never printed.
if ! pct exec "$CTID" -- test -s /etc/homelab/env; then
  if pveum user token list "$TOKEN_USER" --output-format json | jq -e --arg t "$TOKEN_ID" '.[]|select(.tokenid==$t)' >/dev/null; then
    echo "Token $TOKEN_USER!$TOKEN_ID exists but the runner has no env file." >&2
    echo "Remove it (pveum user token remove $TOKEN_USER $TOKEN_ID) and re-run." >&2
    exit 1
  fi
  secret=$(pveum user token add "$TOKEN_USER" "$TOKEN_ID" --privsep 0 --output-format json | jq -r .value)
  keys=$(jq -Rn '[inputs|select(length>0 and (startswith("#")|not))]' </root/.ssh/authorized_keys)
  pct exec "$CTID" -- mkdir -p /etc/homelab
  {
    echo "PROXMOX_URL=$PVE_URL"
    echo "PROXMOX_NODE=$PVE_NODE"
    echo "TF_VAR_proxmox_url=$PVE_URL"
    echo "TF_VAR_proxmox_node=$PVE_NODE"
    echo "TF_VAR_proxmox_api_token=$TOKEN_USER!$TOKEN_ID=$secret"
    # single quotes: dotenv (mise) and systemd both strip them and keep the JSON intact
    echo "TF_VAR_ssh_public_keys='$(jq -c . <<<"$keys")'"
    echo "HOMELAB_BRANCH=$HOMELAB_BRANCH"
  } | pct exec "$CTID" -- sh -c 'umask 077; cat > /etc/homelab/env'
  unset secret
fi

cat <<MSG

Runner ready: ssh root@$CT_IP
  Env file:  /etc/homelab/env  (Proxmox token; chmod 600)
  Checkout:  /opt/homelab
  First run: pct exec $CTID -- bash -lc 'cd /opt/homelab && mise run reconcile'
  Then:      pct exec $CTID -- systemctl enable --now homelab-reconcile.timer
MSG
