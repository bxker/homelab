{{/* What the web server and the worker share: settings, the secrets, and where they write. */}}
{{- define "sure.env" -}}
- { name: SELF_HOSTED, value: "true" }
# Traefik serves https and hands Sure plain http
- { name: RAILS_FORCE_SSL, value: "false" }
- { name: RAILS_ASSUME_SSL, value: "true" }
- { name: APP_DOMAIN, value: {{ printf "%s.%s" .Values.host .Values.domain | quote }} }
# Requests for any other name are refused (its /up health check is exempt)
- { name: ALLOWED_HOSTS, value: {{ printf "%s.%s" .Values.host .Values.domain | quote }} }
- { name: DB_HOST, value: sure-postgres }
- { name: DB_PORT, value: "5432" }
- { name: POSTGRES_USER, value: sure }
- { name: POSTGRES_DB, value: sure_production }
- { name: REDIS_URL, value: "redis://sure-redis:6379/1" }
- name: POSTGRES_PASSWORD
  valueFrom:
    secretKeyRef: { name: sure, key: POSTGRES_PASSWORD }
- name: SECRET_KEY_BASE
  valueFrom:
    secretKeyRef: { name: sure, key: SECRET_KEY_BASE }
{{- end }}

{{- define "sure.pod" -}}
automountServiceAccountToken: false
enableServiceLinks: false
# The image's rails user, which owns its files
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  runAsGroup: 1000
  fsGroup: 1000
  fsGroupChangePolicy: OnRootMismatch
  seccompProfile: { type: RuntimeDefault }
volumes:
  - name: storage
    persistentVolumeClaim: { claimName: sure-storage }
  - name: rails-tmp
    emptyDir: { sizeLimit: 512Mi }
  - name: log
    emptyDir: { sizeLimit: 256Mi }
  - name: tmp
    emptyDir: { sizeLimit: 512Mi }
{{- end }}

{{- define "sure.container" -}}
image: {{ .Values.image }}
env: {{- include "sure.env" . | nindent 2 }}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: { drop: [ALL] }
volumeMounts:
  - { name: storage, mountPath: /rails/storage }
  - { name: rails-tmp, mountPath: /rails/tmp }
  - { name: log, mountPath: /rails/log }
  - { name: tmp, mountPath: /tmp }
{{- end }}
