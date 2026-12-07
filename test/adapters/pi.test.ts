import { describe, it, expect, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { piAdapter, parsePiModels } from "../../src/adapters/pi.js";

describe("pi adapter", () => {
  const saved = process.env.PI_CODING_AGENT_DIR;
  afterEach(() => {
    if (saved === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = saved;
  });

  it("runs print mode without trusting the reviewed repo", () => {
    const cmd = piAdapter.buildCommand({
      skill: "honesty-audit",
      repoPath: "/tmp/r",
      prompt: "P",
      model: "aivas/auto",
    });
    expect(cmd.argv).toEqual(["-p", "--no-session", "--no-approve", "--model", "aivas/auto", "--", "P"]);
  });

  async function withPackages(packages: string[]) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "advrev-pi-test-"));
    await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({ packages }));
    process.env.PI_CODING_AGENT_DIR = dir;
    return piAdapter.authCheck();
  }

  it("is unavailable without pi-subagents and says how to install it", async () => {
    const state = await withPackages(["npm:pi-lens"]);
    expect(state.authenticated).toBe(false);
    expect(state.detail).toContain("pi install npm:pi-subagents");
  });

  it("is available with pi-subagents", async () => {
    expect((await withPackages(["npm:pi-subagents"])).authenticated).toBe(true);
  });

  it("parses the model table into provider/model", () => {
    const out = [
      "Warning: Extension package x",
      "provider        model              context  max-out  thinking  images",
      "aivas           auto:cheap         65.5K    16.4K    yes       no    ",
      "amazon-bedrock  us.anthropic.claude-haiku-5-5  1M  64K  yes  yes",
    ].join("\n");
    expect(parsePiModels(out)).toEqual([
      "aivas/auto:cheap",
      "amazon-bedrock/us.anthropic.claude-haiku-5-5",
    ]);
  });
});
