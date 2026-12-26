# ── Ubuntu Cloud Image ──

resource "proxmox_virtual_environment_download_file" "ubuntu_noble" {
  content_type        = "iso"
  datastore_id        = "local"
  node_name           = var.proxmox_node
  url                 = "https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img"
  file_name           = "noble-server-cloudimg-amd64.img"
  overwrite_unmanaged = true
  # `current` is republished in place. With size checks on, every new upstream
  # image replaced this file and, through disk.file_id, every VM. The image only
  # matters when a VM is created; `mise run rebuild` starts from a fresh download.
  overwrite = false
}

# Changing a running VM's memory, cpu or scsi_hardware reboots it on apply, and
# apply updates VMs in parallel: roll such changes one VM at a time (README.md).

# ── Control Plane ──

resource "proxmox_virtual_environment_vm" "k3s_cp" {
  name      = "k3s-cp-1"
  node_name = var.proxmox_node
  vm_id     = 100
  tags      = ["k3s", "kubernetes", "control-plane"]

  cpu {
    cores = var.k3s_cp_cores
    type  = "host"
  }

  memory { dedicated = var.k3s_cp_memory }

  # Proxmox gives a disk its own IO thread (iothread below) only on this controller.
  scsi_hardware = "virtio-scsi-single"

  disk {
    datastore_id = var.storage_pool
    file_id      = proxmox_virtual_environment_download_file.ubuntu_noble.id
    interface    = "scsi0"
    size         = var.k3s_cp_disk
    iothread     = true
    discard      = "on"
    ssd          = true
  }

  network_device {
    bridge = var.network_bridge
    model  = "virtio"
  }

  initialization {
    ip_config {
      ipv4 {
        address = "${var.k3s_cp_ip}/24"
        gateway = var.network_gateway
      }
    }
    dns {
      servers = ["1.1.1.1", "8.8.8.8"]
    }
    user_account {
      username = "ubuntu"
      keys     = [var.ssh_public_key]
    }
  }

  bios = "ovmf"
  efi_disk {
    datastore_id = var.storage_pool
    file_format  = "raw"
    type         = "4m"
  }

  # Guest agent: lets Proxmox freeze the filesystem for consistent snapshot backups.
  # The Ubuntu image gets the package from Ansible (k3s.yml); the timeout keeps a
  # rebuild from waiting on an agent that isn't installed yet.
  agent {
    enabled = true
    timeout = "2m"
  }

  operating_system { type = "l26" }
  on_boot = true
  machine = "q35"

  # The image only seeds a new disk. A new upstream image must never replace a
  # running VM (and its Longhorn data); rebuild on purpose with `mise run rebuild`.
  lifecycle {
    ignore_changes = [disk[0].file_id]
  }
}

# ── Workers ──

resource "proxmox_virtual_environment_vm" "k3s_workers" {
  count     = length(var.k3s_worker_ips)
  name      = "k3s-worker-${count.index + 1}"
  node_name = var.proxmox_node
  vm_id     = 101 + count.index
  tags      = ["k3s", "kubernetes", "worker"]

  cpu {
    cores = var.k3s_worker_cores
    type  = "host"
  }

  memory { dedicated = var.k3s_worker_memory }

  # Proxmox gives a disk its own IO thread (iothread below) only on this controller.
  scsi_hardware = "virtio-scsi-single"

  disk {
    datastore_id = var.storage_pool
    file_id      = proxmox_virtual_environment_download_file.ubuntu_noble.id
    interface    = "scsi0"
    size         = var.k3s_worker_disk
    iothread     = true
    discard      = "on"
    ssd          = true
  }

  network_device {
    bridge = var.network_bridge
    model  = "virtio"
  }

  initialization {
    ip_config {
      ipv4 {
        address = "${var.k3s_worker_ips[count.index]}/24"
        gateway = var.network_gateway
      }
    }
    dns {
      servers = ["1.1.1.1", "8.8.8.8"]
    }
    user_account {
      username = "ubuntu"
      keys     = [var.ssh_public_key]
    }
  }

  bios = "ovmf"
  efi_disk {
    datastore_id = var.storage_pool
    file_format  = "raw"
    type         = "4m"
  }

  # Guest agent: lets Proxmox freeze the filesystem for consistent snapshot backups.
  # The Ubuntu image gets the package from Ansible (k3s.yml); the timeout keeps a
  # rebuild from waiting on an agent that isn't installed yet.
  agent {
    enabled = true
    timeout = "2m"
  }

  operating_system { type = "l26" }
  on_boot = true
  machine = "q35"

  # See k3s_cp: a new upstream image must never replace a running VM.
  lifecycle {
    ignore_changes = [disk[0].file_id]
  }
}
