{{/* The address Homepage answers to: the domain itself, or <host>.<domain>. */}}
{{- define "homepage.fqdn" -}}
{{- if .Values.host }}{{ printf "%s.%s" .Values.host .Values.domain }}{{ else }}{{ .Values.domain }}{{ end -}}
{{- end }}

{{/* A prometheusmetric widget: up to four PromQL queries, each shown as one number. */}}
{{- define "homepage.metrics" -}}
{{- $metrics := list }}
{{- range $label, $query := .metrics }}
{{- $metrics = append $metrics (dict "label" $label "query" $query) }}
{{- end }}
{{- dict "type" "prometheusmetric" "url" .url "refreshInterval" 30000 "metrics" $metrics | toYaml }}
{{- end }}
