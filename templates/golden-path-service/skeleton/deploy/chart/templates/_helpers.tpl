{{- define "svc.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 40 | trimSuffix "-" -}}
{{- end -}}

{{- define "svc.fullname" -}}
{{- include "svc.name" . -}}
{{- end -}}

{{- define "svc.selectorLabels" -}}
app.kubernetes.io/name: {{ include "svc.name" . }}
{{- end -}}

{{- define "svc.labels" -}}
app: {{ include "svc.name" . }}
app.kubernetes.io/name: {{ include "svc.name" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
backstage.io/kubernetes-id: {{ include "svc.name" . }}
idp.io/owner: {{ .Values.platform.owner | quote }}
{{- if .Values.preview }}
idp.io/preview: "true"
{{- end }}
{{- end -}}
