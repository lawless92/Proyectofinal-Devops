---
name: Grafana Observability Workflows
description: "Use when troubleshooting Grafana data, Prometheus metrics, Loki logs, OpenTelemetry pipelines, or their Kubernetes and Compose configuration."
applyTo: ["observabilidad/grafana/**/*.yaml", "observabilidad/prometheus/**/*.yaml", "observabilidad/loki/**/*.yaml", "observabilidad/otel-collector/**/*.yaml", "app-chart/**/*.yaml", "app/index.js", "docker-compose.yaml"]
---

# Grafana Observability Workflows

- Establish the active runtime first: Docker Compose, the current Kubernetes context and namespace, or AKS. Use the user's current information and live output; do not assume an environment from old sessions or documentation. Treat Argo CD-managed resources as GitOps-controlled.
- Keep the data path clear: Prometheus scrapes the application's `/metrics` endpoint, Loki receives logs, and Grafana queries its configured datasources. Grafana is not the metrics or log store.
- For missing application metrics, trace the current source of truth end to end: confirm the metric in `app/index.js`, render the Helm chart to verify the Service name, namespace, and port, then compare those with the Prometheus target and `metrics_path`. `up{job="node-app"}` reports scrape health, not whether `http_requests_total` exists; query the application metric itself too.
- For missing logs, verify the collector's file-log receiver and export pipeline, Loki's service endpoint, and Grafana's Loki datasource. Check the effective runtime configuration, not only the workspace file.
- Validate the configuration layer being changed, including YAML embedded in ConfigMaps. Preserve pinned image versions; do not replace them with `latest`. Do not apply manifests or otherwise mutate a live cluster unless the user explicitly requests it.