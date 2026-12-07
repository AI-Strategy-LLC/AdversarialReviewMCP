# Pi, Hermes, Goose Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `pi`, `hermes` and `goose` reviewers and register the server globally in six clients.

**Architecture:** Three native adapters beside the existing eight; two shared runner changes (recursion guard, per-run report copies); client registration in a separate script.

**Tech Stack:** TypeScript (ESM), vitest, bash.

**Spec:** `docs/superpowers/specs/2026-12-07-pi-hermes-goose-support-design.md`

## Global Constraints
- Branch `feat/add-opencode-hermes`; never commit to `main`.
- Reviewers run with the user's normal setup; no isolation flags.
- argv only, no shell. Source files under 500 lines.
- Apart from report copies and the recursion marker, existing reviewers do not change.
- Verify config schemas and flags against official docs or `--help` before writing them.
- Every task ends with `npm run typecheck && npm test && npm run build` passing, then a commit.

## Review Focus
1. A harness strips env vars from MCP servers, so the recursion marker never arrives: the nested call must still be refused (Task 7 live check).
2. Registration run twice, or against a config with comments and other servers: one entry, everything else intact (Task 6).
3. Model ids containing `/`, `:` or `#`: copy filenames stay inside the report directory (Task 2).
4. A reviewer prints the artifact delimiters from the prompt without a real report (e.g. echoes the contract): not counted as success (Task 3).
5. Client tool timeout shorter than a review: the call must not be cut off (Task 6).

---

### Task 1: Recursion guard
**Files:** Modify `src/types.ts`, `src/runner.ts`; Test `test/runner.integration.test.ts`

**Produces:** `REVIEW_ACTIVE_ENV = "ADVERSARIAL_REVIEW_ACTIVE"` in `types.ts`.

- [ ] Add failing tests: spawn options have `env.ADVERSARIAL_REVIEW_ACTIVE === "1"`; with `process.env.ADVERSARIAL_REVIEW_ACTIVE="1"`, `runReview` rejects with `/recursive review/` and `spawnMock` is not called. Clear the variable in `beforeEach`.
- [ ] Run `npx vitest run test/runner.integration.test.ts`; expect the two new tests to FAIL.
- [ ] In `runReview`, throw `SafetyError("refusing recursive review: ...")` first; in `runSubprocess`, set the marker after merging adapter env.
- [ ] Tests pass; commit `feat: block recursive reviews`.

### Task 2: Per-run report copies
**Files:** Modify `src/artifacts.ts`, `src/runner.ts`; Test `test/artifacts.test.ts`

**Produces:**
- `runCopyPath(canonicalPath: string, reviewer: string, model: string, now: Date): string`
- `writeRunCopies(repoPath: string, artifacts: CapturedArtifact[], reviewer: string, model: string, now?: Date): Promise<string[]>`

- [ ] Failing tests:
```ts
const now = new Date("2026-12-07T14:05:09.123Z");
expect(runCopyPath("docs/x/REPORT.md", "pi", "aivas/q:3#max", now))
  .toBe("docs/x/REPORT.pi.aivas-q-3-max.20261207T140509123Z.md");
expect(runCopyPath("CHANGES.md", "goose", "(default)", now))
  .toBe("CHANGES.goose.default.20261207T140509123Z.md");
```
Plus: `writeRunCopies` writes one file per captured artifact with identical content and skips `delimiterFound: false`.
- [ ] Run `npx vitest run test/artifacts.test.ts`; expect FAIL.
- [ ] Implement. Model sanitising: runs of characters outside `[A-Za-z0-9._-]` become `-`, then trim leading and trailing `-`. Use `assertContained`.
- [ ] In `runner.ts`, call after `writeArtifacts` with `parsed.modelUsed ?? model ?? "(default)"` and append to `writtenArtifacts`. `reportPath` stays canonical.
- [ ] Tests pass; commit `feat: keep a per-run copy of review artifacts`.

### Task 3: Artifact-required reviewers and model splitting
**Files:** Modify `src/types.ts`, `src/runner.ts`, `src/server.ts`, `src/adapters/_helpers.ts`; Test `test/runner.integration.test.ts`, `test/adapters/parse-output.test.ts`

**Produces:**
- `Adapter.requiresArtifact?: boolean`, `ReviewResult.failed?: boolean`
- `splitModel(model: string): { provider?: string; model: string }`

- [ ] Failing tests: `splitModel("openrouter/anthropic/x")` equals `{provider:"openrouter", model:"anthropic/x"}`; `splitModel("gemma4")` equals `{model:"gemma4"}`. With a stubbed adapter having `requiresArtifact: true` and exit 0: no delimiters gives `failed === true`; delimiters with an empty or whitespace body gives `failed === true`; a real body gives `failed` unset.
- [ ] Run; expect FAIL.
- [ ] Implement. `failed` is true when the primary artifact is missing or blank. `server.ts` returns `isError: true` for failed results in both handlers (extract one shared handler; the two are duplicates).
- [ ] Add a test that stdout equal to `renderArtifactContract("honesty-audit")` gives `failed === true` and writes nothing; fix extraction for `requiresArtifact` adapters if it does not (require each delimiter to be a whole line).
- [ ] Tests pass; commit `feat: fail runs that produce no report`.

### Task 4: Hermes and Goose adapters
**Files:** Create `src/adapters/hermes.ts`, `src/adapters/goose.ts`; Modify `src/types.ts` (`REVIEWER_NAMES`, `AUTO_FALLBACK_ORDER`), `src/adapters/index.ts`, `src/server.ts` (descriptions), `src/runner.ts` (no-reviewer error); Test `test/adapters/build-command.test.ts`

**Consumes:** `splitModel`, `requiresArtifact`.

- [ ] Failing tests for `model: "p/m"`, prompt `PROMPT`:
  - hermes argv `["chat","-Q","--yolo","--source","tool","--provider","p","-m","m","-q",PROMPT]`
  - goose argv `["run","--no-session","-q","--provider","p","--model","m","-t",PROMPT]`, env `{GOOSE_MODE:"auto"}`
  - without a model, neither has provider or model flags
- [ ] Run; expect FAIL.
- [ ] Implement, following `crush.ts`. Both: `requiresArtifact: true`, `supportsReadOnlySandbox: false`, `verifiesAuth: false`. Ephemeral: goose true, hermes false. Auth: hermes needs `~/.hermes/auth.json` or `config.yaml`; goose needs `GOOSE_PROVIDER` or `active_provider:` in `~/.config/goose/config.yaml`. Order: `..."kilo","glm","pi","hermes","goose","claude"` (`pi` arrives in Task 5).
- [ ] Live: run one `honesty-audit` per adapter on this repo with `ref: "HEAD"` and model on `aivas`. Expect a report file and no approval prompt. Check each can delegate (`delegation`, `summon`). If a flag is wrong, fix the test and adapter together.
- [ ] Tests pass; commit `feat: add hermes and goose reviewers`.

### Task 5: Pi adapter
**Files:** Create `src/adapters/pi.ts`; Modify the same registry files as Task 4; Test `test/adapters/build-command.test.ts`, create `test/adapters/pi.test.ts`

- [ ] Live first: `pi -p --no-session --model <working model> "Use the subagent tool to have delegate reply PONG"`. Expect PONG. **If subagents do not work headless, stop and report to the user.**
- [ ] Failing tests: argv `["-p","--no-session","--no-approve","--model","aivas/auto","--",PROMPT]`; `--no-approve` stops the reviewed repo loading its own extensions. With `PI_CODING_AGENT_DIR` pointing at a fixture whose `settings.json` lacks `npm:pi-subagents`, `authCheck()` is unauthenticated and `detail` contains `pi install npm:pi-subagents`.
- [ ] Run; expect FAIL.
- [ ] Implement. `requiresArtifact: true`, ephemeral true, `verifiesAuth: false`. `listModels` runs `pi --list-models` and joins the first two columns as `provider/model`, skipping the header and warnings.
- [ ] Add a `listModels` parser test using two real output rows plus the header and a `Warning:` line.
- [ ] Live `honesty-audit` through the adapter; expect a report.
- [ ] Tests pass; commit `feat: add pi reviewer`.

### Task 6: Client registration
**Files:** Create `bin/register-clients.sh`, `bin/edit-mcp-config.mjs`; Modify `install.sh`, `package.json` (devDependencies `yaml`, `jsonc-parser`); Test `test/register-clients.test.ts`

**Produces:** `upsertServer(client: "kilo"|"crush"|"goose", source: string, bundlePath: string): string` (pure; returns new file text).

- [ ] Check each client's MCP schema and timeout setting in its official docs. Record the URL in a comment beside each writer.
- [ ] Failing tests per client: from a fixture with a comment and another server, output keeps both and adds `adversarial-review` with a timeout of at least 3600 s in that client's unit; applying twice equals applying once; empty source produces a valid file.
- [ ] Run; expect FAIL.
- [ ] Implement with comment-preserving parsers; back up to `<file>.bak-<timestamp>` before writing.
- [ ] `register-clients.sh`: `opencode mcp add --global`, `pi mcp add`, `hermes mcp add --command node --args`, the editor for kilo, crush, goose. Set the timeout for the CLI-added three too. Bundle path follows `bin/deploy-local.sh` overrides; run `npm run deploy:local` first.
- [ ] `install.sh` routes the six targets to it; update usage text. Other targets unchanged.
- [ ] Tests pass; commit `feat: register server with six more clients`.

### Task 7: Docs, deploy, live verification
**Files:** Modify `README.md`

- [ ] README: three reviewer rows, remove "Pi is intentionally not supported", `pi-subagents` prerequisite, `provider/model` convention, report copies, `ref: "HEAD"` for comparisons, six install targets.
- [ ] `bash install.sh --for opencode,kilo,crush,pi,hermes,goose`.
- [ ] In each of the six clients, call `list_reviewers`; expect `pi`, `hermes`, `goose` in the output.
- [ ] Recursion: for pi, hermes, goose, prompt the harness with the marker set (`ADVERSARIAL_REVIEW_ACTIVE=1`) to call `adversarial_review`; expect refusal. If the marker does not reach the MCP server, forward it in that client's server `env` config and re-test; if that cannot work, stop and report.
- [ ] Run `/adversarial-review` or `/code-review` on the branch; fix findings.
- [ ] Commit, push, open PR; print the URL.
