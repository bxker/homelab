#!/usr/bin/env bash
# Runs INSIDE the runner LXC (called by create-runner.sh through `pct exec`).
# Installs the toolchain, checks out the repo and installs the systemd units.
# The timer is installed but NOT enabled: enable it once the first apply worked
# (systemctl enable --now homelab-reconcile.timer).
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

REPO_URL="${REPO_URL:-https://github.com/dinosath/homelab.git}"
BRANCH="${HOMELAB_BRANCH:-main}"

apt-get update -qq
apt-get install -y -qq --no-install-recommends git curl ca-certificates openssh-client \
  xz-utils zstd jq unzip util-linux locales >/dev/null

if [ ! -x /root/.local/bin/mise ]; then
  curl -fsSL https://mise.run | sh
fi
export PATH=/root/.local/bin:$PATH

mkdir -p /etc/homelab
git config --global --add safe.directory '*'
if [ ! -d /opt/homelab/.git ]; then
  if [ -d /opt/homelab-seed ]; then
    # Seeded from the operator's working copy (changes not pushed yet)
    git clone -q /opt/homelab-seed /opt/homelab
    git -C /opt/homelab remote set-url origin "$REPO_URL"
  else
    git clone -q "$REPO_URL" /opt/homelab
  fi
fi
cd /opt/homelab
git checkout -q "$BRANCH" 2>/dev/null || git checkout -q -b "$BRANCH"

# The runner needs no ansible (Proxmox host hardening is run from a workstation).
grep -q MISE_DISABLE_TOOLS /etc/environment || echo "MISE_DISABLE_TOOLS=ansible,pipx" >> /etc/environment
ln -sf /etc/homelab/env /opt/homelab/.env
mise trust -q /opt/homelab/mise.toml
mise install opentofu kubectl helm talosctl

[ -f /root/.ssh/id_ed25519_homelab ] || ssh-keygen -q -t ed25519 -N '' -C gitops-runner -f /root/.ssh/id_ed25519_homelab

install -m 0644 bootstrap/homelab-reconcile.service bootstrap/homelab-reconcile.timer /etc/systemd/system/
systemctl daemon-reload
echo "runner setup complete"
