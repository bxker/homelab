terraform {
  required_version = ">= 1.5.0"
  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = "~> 0.66.0"
    }
    talos = {
      source  = "siderolabs/talos"
      version = "~> 0.12.0"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }
  # State holds the Talos machine secrets and kubeconfig. It stays on the GitOps
  # runner (gitignored) and is covered by the runner's vzdump backup.
  backend "local" {
    path = "terraform.tfstate"
  }
}

provider "proxmox" {
  endpoint  = var.proxmox_url
  api_token = var.proxmox_api_token
  insecure  = true
  ssh {
    username    = "root"
    private_key = file(pathexpand(var.proxmox_ssh_key_path))
  }
}

provider "talos" {}
