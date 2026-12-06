# Talos Linux cluster on Proxmox: image from the Talos Image Factory, VMs, machine
# config, bootstrap, Cilium. Everything is declared here; the GitOps runner applies it.

locals {
  cp_nodes = {
    for i, ip in var.talos_cp_ips : "talos-cp-${i + 1}" => {
      ip     = ip
      vmid   = var.talos_vmid_base + i
      cores  = var.talos_cp_cores
      memory = var.talos_cp_memory
      disk   = var.talos_cp_disk
      data_disk = 0
      role   = "controlplane"
    }
  }
  worker_nodes = {
    for i, ip in var.talos_worker_ips : "talos-worker-${i + 1}" => {
      ip     = ip
      vmid   = var.talos_vmid_base + length(var.talos_cp_ips) + i
      cores  = var.talos_worker_cores
      memory = var.talos_worker_memory
      disk   = var.talos_worker_disk
      data_disk = var.talos_worker_data_disk
      role   = "worker"
    }
  }
  talos_nodes      = merge(local.cp_nodes, local.worker_nodes)
  cluster_endpoint = "https://${var.talos_cp_ips[0]}:6443"
  installer_image  = "factory.talos.dev/nocloud-installer/${talos_image_factory_schematic.this.id}:${var.talos_version}"
}

# ── Image ──
# qemu-guest-agent: Proxmox IP reporting and clean shutdown.
# iscsi-tools + util-linux-tools: Longhorn's requirements on Talos.

resource "talos_image_factory_schematic" "this" {
  schematic = yamlencode({
    customization = {
      systemExtensions = {
        officialExtensions = [
          "siderolabs/qemu-guest-agent",
          "siderolabs/iscsi-tools",
          "siderolabs/util-linux-tools",
        ]
      }
    }
  })
}

resource "proxmox_virtual_environment_download_file" "talos" {
  content_type            = "iso"
  datastore_id            = var.image_datastore
  node_name               = var.proxmox_node
  url                     = "https://factory.talos.dev/image/${talos_image_factory_schematic.this.id}/${var.talos_version}/nocloud-amd64.raw.zst"
  file_name               = "talos-${var.talos_version}-${substr(talos_image_factory_schematic.this.id, 0, 8)}-nocloud-amd64.img"
  decompression_algorithm = "zst"
  overwrite               = false
  overwrite_unmanaged     = true
}

# ── VMs ──

resource "proxmox_virtual_environment_vm" "talos" {
  for_each  = local.talos_nodes
  name      = each.key
  node_name = var.proxmox_node
  vm_id     = each.value.vmid
  tags      = ["talos", "kubernetes", each.value.role]

  cpu {
    cores = each.value.cores
    type  = "host"
  }

  memory { dedicated = each.value.memory }

  disk {
    datastore_id = var.storage_pool
    file_id      = proxmox_virtual_environment_download_file.talos.id
    interface    = "scsi0"
    size         = each.value.disk
    iothread     = true
    discard      = "on"
    ssd          = true
  }

  dynamic "disk" {
    for_each = each.value.data_disk > 0 ? [each.value.data_disk] : []
    content {
      datastore_id = var.storage_pool
      interface    = "scsi1"
      size         = disk.value
      file_format  = "raw"
      iothread     = true
      discard      = "on"
      ssd          = true
    }
  }

  network_device {
    bridge = var.network_bridge
    model  = "virtio"
  }

  # Talos reads this nocloud network config on first boot.
  initialization {
    datastore_id = var.storage_pool
    ip_config {
      ipv4 {
        address = "${each.value.ip}/${var.network_prefix}"
        gateway = var.network_gateway
      }
    }
    dns {
      servers = var.dns_servers
    }
  }

  bios = "ovmf"
  efi_disk {
    datastore_id = var.storage_pool
    file_format  = "raw"
    type         = "4m"
  }

  agent {
    enabled = true
    timeout = "1m"
  }

  operating_system { type = "l26" }
  on_boot = true
  machine = "q35"
  scsi_hardware = "virtio-scsi-single"

  # The image only seeds a new disk. A newer Talos is rolled with `talosctl upgrade`
  # (or by bumping talos_version and the installer image), never by replacing a VM
  # that holds Longhorn data.
  lifecycle {
    ignore_changes = [disk[0].file_id]
  }
}

# ── Machine configuration ──

resource "talos_machine_secrets" "this" {
  talos_version = var.talos_version
}

# Talos 1.14 machine configs are multi-document: settings that exist as their own
# document (install, hostname, kube-controller-manager, ...) must be patched there,
# not in the legacy v1alpha1 section.
locals {
  common_patches = [
    # Cilium is installed below instead of Flannel; it also enforces NetworkPolicy,
    # which the Hermes and alerting policies rely on.
    yamlencode({ apiVersion = "v1alpha1", kind = "KubeFlannelCNIConfig", "$patch" = "delete" }),
    yamlencode({
      apiVersion = "v1alpha1"
      kind       = "UnattendedInstallConfig"
      installer  = { image = local.installer_image }
      provisioning = {
        diskSelector = { match = "disk.dev_path == '/dev/sda'" }
        wipe         = false
      }
    }),
  ]

  # Prometheus scrapes these on the node IP (see prometheus-stack values).
  cp_patches = [
    # Cluster-wide default is `privileged`: Longhorn, MetalLB and friends need it.
    # Workload namespaces opt in to enforcement with their own pod-security labels.
    yamlencode({
      apiVersion    = "v1alpha1"
      kind          = "KubeAdmissionControlConfig"
      name          = "PodSecurity"
      configuration = { defaults = { enforce = "privileged" } }
    }),
    yamlencode({ apiVersion = "v1alpha1", kind = "KubeControllerManagerConfig", extraArgs = { "bind-address" = "0.0.0.0" } }),
    yamlencode({ apiVersion = "v1alpha1", kind = "KubeSchedulerConfig", extraArgs = { "bind-address" = "0.0.0.0" } }),
    yamlencode({ cluster = { etcd = { extraArgs = { "listen-metrics-urls" = "http://0.0.0.0:2381" } } } }),
  ]

  # Longhorn's data disk: a dedicated second disk, mounted at /var/mnt/longhorn.
  worker_patches = [
    yamlencode({
      apiVersion   = "v1alpha1"
      kind         = "UserVolumeConfig"
      name         = "longhorn"
      provisioning = { diskSelector = { match = "!system_disk" }, minSize = "50GB", grow = true }
    }),
  ]
}

data "talos_machine_configuration" "node" {
  for_each           = local.talos_nodes
  cluster_name       = var.cluster_name
  cluster_endpoint   = local.cluster_endpoint
  machine_type       = each.value.role
  machine_secrets    = talos_machine_secrets.this.machine_secrets
  talos_version      = var.talos_version
  kubernetes_version = var.kubernetes_version == "" ? null : var.kubernetes_version
  config_patches = concat(
    local.common_patches,
    [yamlencode({ apiVersion = "v1alpha1", kind = "HostnameConfig", auto = "off", hostname = each.key })],
    each.value.role == "controlplane" ? local.cp_patches : local.worker_patches,
  )
}

data "talos_client_configuration" "this" {
  cluster_name         = var.cluster_name
  client_configuration = talos_machine_secrets.this.client_configuration
  endpoints            = var.talos_cp_ips
  nodes                = [for n in local.talos_nodes : n.ip]
}

resource "talos_machine_configuration_apply" "node" {
  for_each                    = local.talos_nodes
  client_configuration        = talos_machine_secrets.this.client_configuration
  machine_configuration_input = data.talos_machine_configuration.node[each.key].machine_configuration
  node                        = each.value.ip
  endpoint                    = each.value.ip
  depends_on                  = [proxmox_virtual_environment_vm.talos]
}

resource "talos_machine_bootstrap" "this" {
  client_configuration = talos_machine_secrets.this.client_configuration
  node                 = var.talos_cp_ips[0]
  endpoint             = var.talos_cp_ips[0]
  depends_on           = [talos_machine_configuration_apply.node]
}

resource "talos_cluster_kubeconfig" "this" {
  client_configuration = talos_machine_secrets.this.client_configuration
  node                 = var.talos_cp_ips[0]
  endpoint             = var.talos_cp_ips[0]
  depends_on           = [talos_machine_bootstrap.this]
}

# ── CNI ──
# Nodes stay NotReady until a CNI exists, so Cilium can't wait for ArgoCD.

resource "local_sensitive_file" "kubeconfig" {
  content         = talos_cluster_kubeconfig.this.kubeconfig_raw
  filename        = "${path.module}/.generated/kubeconfig"
  file_permission = "0600"
}

resource "terraform_data" "cilium" {
  triggers_replace = {
    version = var.cilium_version
    values  = filesha256("${path.module}/cilium-values.yaml")
    cluster = talos_machine_bootstrap.this.id
  }

  provisioner "local-exec" {
    environment = { KUBECONFIG = local_sensitive_file.kubeconfig.filename }
    command     = <<-EOT
      set -e
      for i in $(seq 1 60); do kubectl get --raw /readyz >/dev/null 2>&1 && break; sleep 5; done
      helm upgrade --install cilium cilium --repo https://helm.cilium.io \
        --version ${var.cilium_version} --namespace kube-system \
        -f ${path.module}/cilium-values.yaml --wait --timeout 10m
    EOT
  }
}

data "talos_cluster_health" "this" {
  client_configuration = talos_machine_secrets.this.client_configuration
  control_plane_nodes  = var.talos_cp_ips
  worker_nodes         = var.talos_worker_ips
  endpoints            = var.talos_cp_ips
  depends_on           = [terraform_data.cilium]
}
