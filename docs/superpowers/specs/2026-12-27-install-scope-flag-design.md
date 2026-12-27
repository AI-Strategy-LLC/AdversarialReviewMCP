# install.sh `--scope` flag: design

**Intent:** let the user register the MCP server with Claude Code at user scope by choice.

**Goals**
- `bash install.sh --for claude --scope local|user`, default `local` (current behaviour).
- `--scope user` also removes this checkout's `local` entry, which would override it, and says so.
- Removal always names the scope: `claude mcp remove -s <scope>`.
- `--scope` without a `claude` target prints a warning.
- Help text and README updated.

**Non-goals:** `project` scope; scope for other clients; switching user scope to the deployed bundle.

**Constraints:** user scope points at this checkout's `dist/server.js`; moving or breaking the checkout breaks it in every project. `npm run deploy:local` is the alternative.

**Approaches**
1. `--scope local|user`, default `local`. Mirrors `claude mcp add -s`. **Chosen.**
2. `--user` boolean. Shorter, but does not mirror the CLI.

**Left to the builder:** message wording.
