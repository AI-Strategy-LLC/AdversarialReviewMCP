import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const NAME = "adversarial-review";
let root: string;
let stubs: string;
let log: string;

function executable(path: string, body: string): void {
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "install-scope-"));
  stubs = join(root, "stubs");
  log = join(root, "claude.log");
  for (const dir of ["stubs", "bin", "dist", "node_modules/yaml", "node_modules/jsonc-parser"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  copyFileSync(resolve(__dirname, "../install.sh"), join(root, "install.sh"));
  writeFileSync(join(root, "bin/sync-guidance.sh"), "exit 0\n");
  writeFileSync(join(root, "dist/server.js"), "");
  executable(join(stubs, "npm"), "exit 0");
  // `mcp remove -s <scope>` succeeds only for scopes listed in $EXISTING.
  executable(
    join(stubs, "claude"),
    `echo "$*" >> "${log}"
if [[ "$1 $2" == "mcp remove" ]]; then [[ " $EXISTING " == *" $4 "* ]]; exit; fi`,
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function install(args: string[], existing = "") {
  const env = { PATH: `${stubs}:/usr/bin:/bin`, HOME: root, EXISTING: existing };
  const run = spawnSync("/bin/bash", [join(root, "install.sh"), ...args], { env, encoding: "utf8" });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  return { ...run, calls };
}

// The script resolves its own directory with `pwd`, so match on the suffix.
const added = (calls: string[], scope: string) =>
  calls.some((c) => c.startsWith(`mcp add -s ${scope} ${NAME} -- node `) && c.endsWith("/dist/server.js"));

describe("install.sh --scope", () => {
  it("defaults to local", () => {
    const { status, calls } = install(["--for", "claude"]);
    expect(status).toBe(0);
    expect(added(calls, "local")).toBe(true);
    expect(calls.join("\n")).not.toContain("-s user");
  });

  it.each([
    [["--for", "claude", "--scope", "user"]],
    [["--scope", "user", "--for", "claude"]],
  ])("registers at user scope: %j", (args) => {
    const { status, calls } = install(args);
    expect(status).toBe(0);
    expect(calls).toContain(`mcp remove -s user ${NAME}`);
    expect(calls).toContain(`mcp remove -s local ${NAME}`);
    expect(added(calls, "user")).toBe(true);
  });

  it("leaves the user entry alone at local scope", () => {
    const { calls } = install(["--for", "claude", "--scope", "local"], "local user");
    expect(calls).toContain(`mcp remove -s local ${NAME}`);
    expect(calls).not.toContain(`mcp remove -s user ${NAME}`);
  });

  it("reports a removed local entry", () => {
    const { stdout } = install(["--for", "claude", "--scope", "user"], "local");
    expect(stdout).toContain("Removed existing local-scope registration");
    expect(stdout).not.toContain("Removed existing user-scope registration");
  });

  it.each([[["--scope", "project"]], [["--scope", "global"]], [["--scope"]]])(
    "rejects a bad or missing scope: %j",
    (scopeArgs) => {
      const { status, stderr, stdout, calls } = install(["--for", "claude", ...scopeArgs]);
      expect(status).toBe(2);
      expect(stderr).toContain("local|user");
      expect(stdout).not.toContain("Installing dependencies");
      expect(calls).toEqual([]);
    },
  );

  it("warns when there is no claude target", () => {
    const { status, stderr } = install(["--for", "codex", "--scope", "user"]);
    expect(status).toBe(0);
    expect(stderr).toContain("--scope only applies to Claude Code");
    expect(readFileSync(join(root, ".codex/config.toml"), "utf8")).toContain(NAME);
  });

  it("warns when there is no --for at all", () => {
    const { status, stderr, calls } = install(["--scope", "user"]);
    expect(status).toBe(0);
    expect(stderr).toContain("--scope only applies to Claude Code");
    expect(calls).toEqual([]);
  });

  it("prints manual instructions that match the scope when claude is missing", () => {
    rmSync(join(stubs, "claude"));
    expect(install(["--for", "claude"]).stdout).toContain(`claude mcp add -s local ${NAME}`);
    expect(install(["--for", "claude", "--scope", "user"]).stdout).toContain('under "mcpServers"');
  });

  it("documents --scope in help", () => {
    const { stdout } = install(["--help"]);
    expect(stdout).toContain("--scope");
    expect(stdout).toContain("to dispatch review skills");
  });
});
