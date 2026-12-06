# Debian 13 VMs for agents, from the official cloud image + cloud-init.

resource "proxmox_virtual_environment_download_file" "debian" {
  count               = length(var.agent_ips) > 0 ? 1 : 0
  content_type        = "iso"
  datastore_id        = var.image_datastore
  node_name           = var.proxmox_node
  url                 = "https://cloud.debian.org/images/cloud/trixie/latest/debian-13-generic-amd64.qcow2"
  file_name           = "debian-13-generic-amd64.img"
  overwrite           = false
  overwrite_unmanaged = true
}

# cloud-init user data: what an agent VM needs to run coding agents in containers.
resource "proxmox_virtual_environment_file" "agent_cloud_init" {
  count        = length(var.agent_ips)
  content_type = "snippets"
  datastore_id = var.image_datastore
  node_name    = var.proxmox_node
  source_raw {
    file_name = "agent-${count.index + 1}-cloud-init.yaml"
    data      = <<-EOT
      #cloud-config
      hostname: agent-${count.index + 1}
      manage_etc_hosts: true
      users:
        - name: debian
          groups: [sudo]
          shell: /bin/bash
          sudo: ALL=(ALL) NOPASSWD:ALL
          lock_passwd: true
          ssh_authorized_keys: ${jsonencode(var.ssh_public_keys)}
      package_update: true
      packages:
        - qemu-guest-agent
        - docker.io
        - git
        - curl
        - jq
        - tmux
        - nodejs
        - npm
        - python3-venv
        - ca-certificates
      runcmd:
        - systemctl enable --now qemu-guest-agent
        - systemctl enable --now docker
        - usermod -aG docker debian
    EOT
  }
}

resource "proxmox_virtual_environment_vm" "agent" {
  count     = length(var.agent_ips)
  name      = "agent-${count.index + 1}"
  node_name = var.proxmox_node
  vm_id     = var.agent_vmid_base + count.index
  tags      = ["agent", "debian"]

  cpu {
    cores = var.agent_cores
    type  = "host"
  }

  memory { dedicated = var.agent_memory }

  disk {
    datastore_id = var.storage_pool
    file_id      = proxmox_virtual_environment_download_file.debian[0].id
    interface    = "scsi0"
    size         = var.agent_disk
    iothread     = true
    discard      = "on"
    ssd          = true
  }

  network_device {
    bridge = var.network_bridge
    model  = "virtio"
  }

  initialization {
    datastore_id = var.storage_pool
    ip_config {
      ipv4 {
        address = "${var.agent_ips[count.index]}/${var.network_prefix}"
        gateway = var.network_gateway
      }
    }
    dns {
      servers = var.dns_servers
    }
    user_data_file_id = proxmox_virtual_environment_file.agent_cloud_init[count.index].id
  }

  bios = "ovmf"
  efi_disk {
    datastore_id = var.storage_pool
    file_format  = "raw"
    type         = "4m"
  }

  # Debian's cloud image ships qemu-guest-agent.
  agent {
    enabled = true
    timeout = "2m"
  }

  operating_system { type = "l26" }
  on_boot       = true
  machine       = "q35"
  scsi_hardware = "virtio-scsi-single"

  # Seeds the disk only; never replace an agent VM because Debian republished "latest".
  lifecycle {
    ignore_changes = [disk[0].file_id]
  }
}
