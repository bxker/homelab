{{- define "backups.restic" -}}
envFrom:
  - secretRef: { name: backup-bucket }
env:
  - { name: APP, value: {{ . }} }
  - { name: RESTIC_CACHE_DIR, value: /tmp/cache }
{{- end }}

{{/* root reads files of other owners only with DAC_OVERRIDE */}}
{{- define "backups.locked" -}}
{{- $caps := dict "drop" (list "ALL") -}}
{{- if and (hasKey . "user") (eq (int .user) 0) }}{{ $_ := set $caps "add" (list "DAC_OVERRIDE") }}{{ end -}}
{{- dict "allowPrivilegeEscalation" false "readOnlyRootFilesystem" true "capabilities" $caps | toJson -}}
{{- end }}

{{- define "backups.resources" -}}
{ requests: { cpu: 50m, memory: 128Mi }, limits: { memory: 1Gi } }
{{- end }}

{{- define "backups.testMounts" -}}
[{ name: scripts, mountPath: /scripts, readOnly: true }, { name: tmp, mountPath: /tmp }, { name: restore, mountPath: /restore }]
{{- end }}
