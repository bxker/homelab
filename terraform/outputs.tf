output "talos_nodes" {
  value = { for k, n in local.talos_nodes : k => n.ip }
}

output "agent_vms" {
  value = { for i, ip in var.agent_ips : "agent-${i + 1}" => ip }
}

output "kubeconfig" {
  value     = talos_cluster_kubeconfig.this.kubeconfig_raw
  sensitive = true
}

output "talosconfig" {
  value     = data.talos_client_configuration.this.talos_config
  sensitive = true
}
