# install.sh --scope Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let `install.sh` register with Claude Code at `local` or `user` scope.

**Architecture:** One new argument parsed in `install.sh`, consumed by `register_claude_code`. Tests run a copy of the script in a temp directory with stub `claude` and `npm` on `PATH`.

**Tech Stack:** Bash (macOS 3.2 compatible), Vitest.

**Spec:** docs/superpowers/specs/2026-12-27-install-scope-flag-design.md

## Global Constraints
- Flag: `--scope local|user`, default `local`.
- Base branch and PR target: `main`.
- Tests must never call the real `claude` CLI or touch the real `HOME`.

## Review Focus
- `--scope` with no value or a bad value (`project`, `global`): exit 2 before any build.
- `--scope user --for claude` (either order): same result.
- No existing registration: the failed `remove` does not abort under `set -e`.
- `--scope user --for codex`: warns, still registers Codex.
- `claude` not on PATH: manual instructions match the chosen scope.

---

### Task 1: `--scope` flag

**Files:**
- Modify: `install.sh` (header comment, argument loop, `register_claude_code`, `print_claude_manual`, `print_default_summary`)
- Modify: `README.md:153-180`
- Test: `test/install-scope.test.ts` (create)

**Interfaces:**
- Produces: shell variable `SCOPE` (`local` | `user`, default `local`).

- [ ] **Step 1: Write the failing tests**

Harness: copy `install.sh` into a temp dir holding a no-op `bin/sync-guidance.sh`, `dist/server.js`, `node_modules/yaml/` and `node_modules/jsonc-parser/`. Stub `npm` (exit 0) and `claude` (append `"$*"` to a log; `mcp remove` exits 1 unless the test says an entry exists). Run with `PATH=<stubs>:/usr/bin:/bin` and `HOME=<temp>`.

Cases and assertions (`add` = `mcp add -s <scope> adversarial-review -- node <tmp>/dist/server.js`):
- `defaults to local`: log has `add` with `local`; no `-s user`.
- `registers at user scope`: log has `mcp remove -s user adversarial-review`, `mcp remove -s local adversarial-review`, `add` with `user`; same for both argument orders.
- `local scope leaves user entry alone`: log has no `remove -s user`.
- `reports a removed local entry`: with an existing entry, stdout contains `local`and `Removed`.
- `rejects bad or missing scope`: `project`, `global`, no value → status 2, empty log, stderr contains `local|user`.
- `warns without claude target`: `--for codex --scope user` → status 0, stderr contains `--scope only applies to Claude Code`.
- `manual fallback honours scope`: no `claude` stub; `local` prints `claude mcp add -s local`, `user` prints the `~/.claude.json` snippet.
- `help documents scope`: `--help` stdout contains `--scope` and `to dispatch review skills`.

- [ ] **Step 2: Run** `npx vitest run test/install-scope.test.ts`. Expected: FAIL (`Unknown argument: --scope`).

- [ ] **Step 3: Implement in `install.sh`**
- Parse `--scope`; validate right after the loop, before `sync_guidance`.
- `register_claude_code`: replace the `claude mcp list | grep` block with `claude mcp remove -s "$SCOPE"`, plus `-s local` when `SCOPE=user`; report each successful removal. Then `claude mcp add -s "$SCOPE"`.
- `--help` uses `head -n 20`; raise it if the header grows past that.

- [ ] **Step 4: Update README** with the flag, the default, and the checkout-dependency caveat for user scope.

- [ ] **Step 5: Verify** `npm install && npm run build && npm run typecheck && npm test && bash -n install.sh`. Expected: all exit 0; `git status` shows no unintended `package-lock.json` change.

- [ ] **Step 6: Commit** `git add install.sh README.md test/install-scope.test.ts && git commit -m "feat: add --scope local|user to install.sh"`
