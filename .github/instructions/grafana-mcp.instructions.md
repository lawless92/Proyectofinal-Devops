---
name: Grafana MCP Configuration
description: "Use when editing or troubleshooting the Grafana MCP server configuration in .vscode/mcp.json, including Docker stdio, endpoint, and token input."
applyTo: ".vscode/mcp.json"
---

# Grafana MCP Configuration

- This file configures the `grafana` MCP server over stdio using Docker. Keep the server ID and transport stable unless the user requests a change.
- Keep MCP connection settings separate from the self-hosted Kubernetes Grafana stack in `observabilidad/grafana/`; changing `.vscode/mcp.json` does not change that deployment or its provisioned datasources.
- The current setup maps `grafana.local.com` to `192.168.0.35` in the container and connects to `https://grafana.local.com:30001`. Check Docker availability and endpoint reachability before changing connection settings.
- Keep `GRAFANA_SERVICE_ACCOUNT_TOKEN` as a VS Code input reference with a password prompt. Never hardcode, print, or ask the user to paste the token into chat; avoid exposing environment values in command output.
- `--tls-skip-verify` disables certificate validation. Do not add or broaden TLS bypasses; prefer a trusted certificate where possible and account for the existing bypass when troubleshooting.
- Validate configuration-only edits as JSON with `python -m json.tool .vscode/mcp.json`. This repository has no dedicated MCP configuration test.
- MCP calls can change live Grafana resources. Do not create, update, or delete dashboards, alerts, annotations, folders, or other resources unless the user explicitly asks for that operation.