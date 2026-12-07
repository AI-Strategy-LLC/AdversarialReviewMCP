#!/usr/bin/env bash
# Register the deployed bundle, at user level, with one MCP client.
# Usage: bin/register-clients.sh <opencode|kilo|crush|pi|hermes|goose> <server.mjs>
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAME="adversarial-review"
client="$1"
bundle="$2"
config_home="${XDG_CONFIG_HOME:-$HOME/.config}"

edit() {
  node "${SCRIPT_DIR}/edit-mcp-config.mjs" "$1" "$2" "${bundle}"
}

echo "==> Registering with ${client}"
if ! command -v "${client}" >/dev/null 2>&1; then
  echo "    ${client} not on PATH — skipped"
  exit 0
fi

case "${client}" in
  # OpenCode's own tool-call timeout defaults to 12 hours.
  opencode) opencode mcp add --global "${NAME}" -- node "${bundle}" ;;
  kilo) edit kilo "${config_home}/kilo/kilo.jsonc" ;;
  crush) edit crush "${config_home}/crush/crush.json" ;;
  pi)
    edit pi "${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/mcp.json"
    echo "    As a reviewer, pi also needs: pi install npm:pi-subagents"
    ;;
  hermes) edit hermes "${HERMES_HOME:-$HOME/.hermes}/config.yaml" ;;
  goose) edit goose "${config_home}/goose/config.yaml" ;;
  *)
    echo "Unknown client: ${client}" >&2
    exit 2
    ;;
esac
