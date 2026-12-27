#!/usr/bin/env bash
# Build and (optionally) register the adversarial-review MCP server with one
# or more MCP-aware CLIs.
#
# Usage:
#   bash install.sh                 # build only, print setup snippets
#   bash install.sh --for claude    # build + register with Claude Code
#   bash install.sh --for claude --scope user
#                                   # Claude Code scope: local (default) | user
#   bash install.sh --for codex     # build + register with Codex
#   bash install.sh --for antigravity  # build + register with Antigravity CLI (agy mcp add)
#   bash install.sh --for claude,codex
#   bash install.sh --for opencode,kilo,crush,pi,hermes,goose
#                                   # user-level, using the deployed bundle
#
# The server is read-only on the repo, ambient-auth (each CLI uses its own
# session), and is intended to be invoked by Claude (or another MCP client)
# to dispatch review skills to a *different* CLI than the caller.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_NAME="adversarial-review"
SERVER_ENTRY="${SCRIPT_DIR}/dist/server.js"

TARGETS=""
SCOPE="local"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --for)
      TARGETS="$2"
      shift 2
      ;;
    --scope)
      SCOPE="${2:-}"
      shift
      [[ $# -gt 0 ]] && shift
      ;;
    --help|-h)
      grep '^#' "$0" | sed 's/^# \{0,1\}//' | head -n 20
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

case "${SCOPE}" in
  local|user) ;;
  *)
    echo "Invalid --scope '${SCOPE}' (expected local|user)" >&2
    exit 2
    ;;
esac

sync_guidance() {
  # Pull the architectural-guidance docs into src/guidance/ if a canonical
  # source is on disk. The sync is a no-op if DevTeamSwarm.app (or a
  # developer's local DevTeamSwarmControl checkout) is not present — the
  # MCP server still runs, with prompts that reference the guidance falling
  # back to a brief stub. See bin/sync-guidance.sh for resolution order.
  echo "==> Syncing architectural guidance into src/guidance/"
  if ! bash "${SCRIPT_DIR}/bin/sync-guidance.sh"; then
    echo "    sync-guidance.sh failed — continuing with whatever is in src/guidance/" >&2
  fi
}

build_server() {
  echo "==> Installing dependencies and building TypeScript"
  cd "${SCRIPT_DIR}"
  if [[ ! -d node_modules/yaml || ! -d node_modules/jsonc-parser ]]; then
    npm install
  fi
  npm run build
  if [[ ! -f "${SERVER_ENTRY}" ]]; then
    echo "Build did not produce ${SERVER_ENTRY}" >&2
    exit 1
  fi
}

register_claude_code() {
  echo "==> Registering with Claude Code (claude mcp add)"
  if ! command -v claude >/dev/null 2>&1; then
    echo "    claude CLI not on PATH — falling back to manual instructions"
    print_claude_manual
    return
  fi
  # A local entry overrides a user one, so --scope user clears both.
  local scopes="${SCOPE}" scope
  if [[ "${SCOPE}" == "user" ]]; then
    scopes="user local"
  fi
  for scope in ${scopes}; do
    if claude mcp remove -s "${scope}" "${SERVER_NAME}" >/dev/null 2>&1; then
      echo "    Removed existing ${scope}-scope registration"
    fi
  done
  claude mcp add -s "${SCOPE}" "${SERVER_NAME}" -- node "${SERVER_ENTRY}"
  echo "    Registered. Verify with: claude mcp list"
}

print_claude_manual() {
  # A top-level "mcpServers" entry is user scope; local scope needs the CLI.
  if [[ "${SCOPE}" == "local" ]]; then
    cat <<EOF
    Once the claude CLI is available, run from ${SCRIPT_DIR}:

      claude mcp add -s local ${SERVER_NAME} -- node "${SERVER_ENTRY}"
EOF
    return
  fi
  cat <<EOF
    Add this entry to ~/.claude.json under "mcpServers":

      "${SERVER_NAME}": {
        "command": "node",
        "args": ["${SERVER_ENTRY}"]
      }
EOF
}

register_codex() {
  echo "==> Registering with Codex (~/.codex/config.toml)"
  local cfg="${HOME}/.codex/config.toml"
  mkdir -p "${HOME}/.codex"
  if [[ -f "${cfg}" ]] && grep -q "^\[mcp_servers\.${SERVER_NAME}\]" "${cfg}"; then
    echo "    Codex config already has [mcp_servers.${SERVER_NAME}] — leaving in place. Edit manually if needed."
    return
  fi
  cat >> "${cfg}" <<EOF

[mcp_servers.${SERVER_NAME}]
command = "node"
args = ["${SERVER_ENTRY}"]
EOF
  echo "    Appended [mcp_servers.${SERVER_NAME}] to ${cfg}"
}

register_antigravity() {
  echo "==> Registering with Antigravity CLI (agy mcp add)"
  if ! command -v agy >/dev/null 2>&1; then
    echo "    agy CLI not on PATH — install Antigravity CLI first (https://antigravity.google/docs/cli/overview)"
    return
  fi
  if agy mcp list 2>/dev/null | grep -q "${SERVER_NAME}"; then
    echo "    ${SERVER_NAME} already registered; removing and re-adding"
    agy mcp remove "${SERVER_NAME}" >/dev/null 2>&1 || true
  fi
  agy mcp add "${SERVER_NAME}" -- node "${SERVER_ENTRY}"
  echo "    Registered. Verify with: agy mcp list"
}

register_copilot() {
  echo "==> GitHub Copilot CLI setup (manual)"
  cat <<EOF
    Add to ~/.copilot/mcp-config.json under "mcpServers":

      "${SERVER_NAME}": {
        "command": "node",
        "args": ["${SERVER_ENTRY}"]
      }
EOF
}

register_cursor() {
  echo "==> Cursor setup (manual)"
  cat <<EOF
    Add to ~/.cursor/mcp.json under "mcpServers":

      "${SERVER_NAME}": {
        "command": "node",
        "args": ["${SERVER_ENTRY}"]
      }
EOF
}

print_default_summary() {
  cat <<EOF

==> Build complete. To wire the server into an MCP client, run one of:

    bash install.sh --for claude       # Claude Code (uses 'claude mcp add')
    bash install.sh --for claude --scope user  # ...for all your projects
    bash install.sh --for codex        # Codex (~/.codex/config.toml)
    bash install.sh --for antigravity  # Antigravity CLI (uses 'agy mcp add')
    bash install.sh --for copilot      # GitHub Copilot CLI (prints manual snippet)
    bash install.sh --for cursor       # Cursor (prints manual snippet)
    bash install.sh --for claude,codex # multiple at once
    bash install.sh --for opencode,kilo,crush,pi,hermes,goose  # global, deployed bundle

Reviewer prerequisites (per CLI you intend to use as a *reviewer*):
  - Install the matching CLI (codex / agy / opencode / crush / kilo / copilot / claude)
  - Run \`bash <repo>/install.sh --for <cli>\` so the review skills land in
    that CLI's config dir.
  - Sign into that CLI (ambient auth — this MCP server never sees secrets).

EOF
}

DEPLOYED=""
register_deployed() {
  if [[ -z "${DEPLOYED}" ]]; then
    npm run deploy:local
    DEPLOYED="${ADVERSARIAL_REVIEW_DEPLOY_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/adversarial-review-mcp}/server.mjs"
  fi
  bash "${SCRIPT_DIR}/bin/register-clients.sh" "$1" "${DEPLOYED}"
}

sync_guidance
build_server

if [[ "${SCOPE}" != "local" && ",${TARGETS}," != *,claude,* && ",${TARGETS}," != *,claude-code,* ]]; then
  echo "Warning: --scope only applies to Claude Code (--for claude); ignored" >&2
fi

if [[ -z "${TARGETS}" ]]; then
  print_default_summary
  exit 0
fi

IFS=',' read -ra TARGET_LIST <<< "${TARGETS}"
for target in "${TARGET_LIST[@]}"; do
  case "${target}" in
    claude|claude-code) register_claude_code ;;
    codex) register_codex ;;
    antigravity|agy) register_antigravity ;;
    copilot) register_copilot ;;
    cursor) register_cursor ;;
    opencode|kilo|crush|pi|hermes|goose) register_deployed "${target}" ;;
    *)
      echo "Unknown target: ${target} (supported: claude, codex, antigravity, copilot, cursor, opencode, kilo, crush, pi, hermes, goose)" >&2
      exit 2
      ;;
  esac
done

cat <<EOF

==> Done. Verify with:
    - Claude Code: \`claude mcp list\`
    - Codex: open a Codex session and ask it to list its MCP tools
    - Antigravity: \`agy mcp list\`
    - Copilot / Cursor: restart the client to pick up the config change
EOF
