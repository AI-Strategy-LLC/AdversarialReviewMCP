# Pi, Hermes and Goose reviewers; six new client registrations

## Intent
Harnesses can produce different results from the same model. The user wants to
experiment with that, so Hermes and Goose must work both as MCP clients and as
reviewers, and Pi as a reviewer too.

## Goals
1. New reviewers `pi`, `hermes`, `goose`, usable through every existing review tool.
2. `install.sh --for` registers the server, at user (global) level, in opencode,
   kilo, crush, pi, hermes and goose.
3. The same model can be named for different harnesses and the results compared.

## Non-goals
- A compare tool that fans out one request across harnesses.
- Changes to the review prompts or skills.
- Changing how existing reviewers run (apart from the report copies).

## Anti-goals
- A reviewer that "succeeds" without running the skill or emitting its artifact.
- A reviewer that calls this server again and recurses.

## Constraints
- Reviewers run with the user's **normal setup** (memory, context files,
  extensions, config). No isolation flags.
- Pi needs `pi-subagents` for skills that use subagents. Installed here: Pi
  1.8.0; `pi-subagents` installed 2026-12-07 with the user's approval.
- Observed CLIs: Hermes 0.22.5, Goose 1.62.0.
- Existing safety rules apply: argv only (no shell), `validateModel`, worktree
  isolation by default, artifacts captured from stdout.
- None of the three has a known read-only sandbox flag.
- Source files stay under 500 lines.

## Approaches
- **A. Native adapter per CLI (chosen by the user).** Matches the existing eight;
  quirks stay isolated; some repetition.
- **B. Config-driven generic adapter.** Auth, model flags and permissions differ
  too much.
- **C. A plus a compare tool.** More work before it is known what to compare.

## Design

### Reviewers
One file each in `src/adapters/`, added to `REVIEWER_NAMES`, `ADAPTERS`, the
tool descriptions in `server.ts`, the "no reviewer" error in `runner.ts`, tests
and README (which currently says Pi is unsupported).

| Reviewer | Headless invocation (starting point, verify live) |
|---|---|
| pi | `pi -p --no-session [--model provider/id] <prompt>` |
| hermes | `hermes chat -Q --query-file - --yolo [--provider p -m model]`, prompt on stdin |
| goose | `goose run --no-session -q -i - [--provider p --model m]`, prompt on stdin; auto-approval via `GOOSE_MODE=auto` |

Each adapter implements `probe`, `authCheck` (read-only config inspection;
`verifiesAuth: false` where it cannot be verified) and `parseOutput`.
`listModels` only where the CLI has a listing command (`pi --list-models`).

Each must be able to run without an interactive prompt, and delegate to
subagents (pi: `pi-subagents`; hermes: `delegation` toolset; goose: `summon`
extension). If `pi-subagents` is missing, the pi reviewer reports itself
unavailable with the install command.

`auto` order: the three are appended after `kilo`/`glm`, before `claude`
(builder's order is pi, hermes, goose).

### Failed runs (author's call)
For pi, hermes and goose, a run that yields no primary artifact is returned as
an error, even on exit code 0. The artifact is the evidence that the review ran;
there is no deeper check that the skill was loaded. Existing reviewers are
unchanged.

### Model naming
`model` is `provider/model`. Hermes and Goose split on the **first** `/` into
their provider and model flags; a value without `/` is passed as the model only.
Pi takes the string unchanged. Omitted means the CLI's default.

### Recursion guard
Reviewers inherit the user's setup, which will include this server. The server
sets a marker env var on every reviewer subprocess and refuses review calls when
it sees it. Some harnesses filter the environment passed to MCP servers, so
this must be verified per harness; where it does not propagate, use another
mechanism that is verified to work.

### Comparing results
Today each skill writes one canonical report path, so a second harness
overwrites the first. For every reviewer, keep writing the canonical path and
also write a copy of each artifact beside it, named with reviewer, model
(filename-safe) and timestamp. This is the one change to existing reviewers.

Reports written by one run leave the repo dirty, and the default clean-tree check
then refuses the next run. Comparison runs pass `ref: "HEAD"`, which skips that
check. Document this in the README; the safety rule does not change.

### Client registration
`install.sh --for opencode,kilo,crush,pi,hermes,goose`, idempotent, using the
CLI's own `mcp add` where one exists and a safe config edit otherwise (back up
first; never rewrite unrelated settings). Pi currently loads `pi-mcp-adapter`,
which also reads `~/.pi/agent/mcp.json`.

These six register the deployed bundle
(`~/.local/share/adversarial-review-mcp/server.mjs`, honouring the same
overrides as `bin/deploy-local.sh`), so they do not depend on the checkout.
Existing `--for` targets are unchanged.

Client tool timeouts: reviews run up to 900 s by default. Where a client has a
shorter MCP tool timeout, set it to at least 3600 s for this server.

### Installing pi-subagents
`pi install npm:pi-subagents` is a documented prerequisite. The installer prints
it and does not install third-party packages itself.

## Verification
- Unit tests for command building, model splitting, recursion guard, report copy.
- Per new reviewer: one real `honesty-audit` run that yields the artifact.
- Per client: the CLI lists the server's tools, and one real tool call succeeds.

## Left to the builder
Exact flags after live testing, auth detection per CLI, config edit method.
