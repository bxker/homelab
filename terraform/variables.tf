variable "proxmox_url" {
  description = "Proxmox API URL (e.g., https://192.168.1.150:8006)"
  type        = string
}

variable "proxmox_api_token" {
  description = "API token: user@realm!tokenid=secret"
  type        = string
  sensitive   = true
}

variable "proxmox_ssh_key_path" {
  description = "Private key the provider uses to SSH to the Proxmox host (disk import)"
  type        = string
  default     = "~/.ssh/id_ed25519_homelab"
}

variable "proxmox_node" {
  type    = string
  default = "deskminix300"
}

variable "network_bridge" {
  type    = string
  default = "vmbr0"
}

variable "network_gateway" {
  type    = string
  default = "192.168.1.1"
}

variable "network_prefix" {
  type    = number
  default = 24
}

variable "dns_servers" {
  type    = list(string)
  default = ["1.1.1.1", "8.8.8.8"]
}

variable "storage_pool" {
  type    = string
  default = "local-lvm"
}

variable "image_datastore" {
  description = "File-based datastore that holds downloaded disk images"
  type        = string
  default     = "local"
}

variable "ssh_public_keys" {
  description = "SSH public keys injected into the agent VMs via cloud-init"
  type        = list(string)
}

# ── Talos ──

variable "cluster_name" {
  type    = string
  default = "homelab"
}

variable "talos_version" {
  type    = string
  default = "v1.14.7"
}

# Empty: the Talos provider's default for the pinned Talos version.
variable "kubernetes_version" {
  type    = string
  default = ""
}

variable "cilium_version" {
  type    = string
  default = "1.20.5"
}

variable "talos_vmid_base" {
  description = "First VMID for Talos nodes; control planes first, then workers"
  type        = number
  default     = 120
}

variable "talos_cp_ips" {
  description = "One entry per control-plane node. The first one is the Kubernetes API endpoint."
  type        = list(string)
  default     = ["192.168.1.171"]
}

variable "talos_worker_ips" {
  type    = list(string)
  default = ["192.168.1.172", "192.168.1.173"]
}

variable "talos_cp_cores" {
  type    = number
  default = 2
}

variable "talos_cp_memory" {
  type    = number
  default = 4096
}

variable "talos_cp_disk" {
  type    = number
  default = 20
}

variable "talos_worker_cores" {
  type    = number
  default = 4
}

variable "talos_worker_memory" {
  type    = number
  default = 8192
}

variable "talos_worker_disk" {
  type    = number
  default = 60
}

variable "talos_worker_data_disk" {
  description = "Second disk per worker for Longhorn (GB); 0 for none"
  type        = number
  default     = 100
}

# ── Agent VMs ──

variable "agent_vmid_base" {
  type    = number
  default = 130
}

variable "agent_ips" {
  description = "One Debian agent VM per entry (agent-1, agent-2, ...). Empty list: none."
  type        = list(string)
  default     = ["192.168.1.181", "192.168.1.182"]
}

variable "agent_cores" {
  type    = number
  default = 4
}

variable "agent_memory" {
  type    = number
  default = 8192
}

variable "agent_disk" {
  type    = number
  default = 60
}
