import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  Adapter,
  AuthState,
  BuildCommandInput,
  BuildCommandResult,
  ModelList,
  ParseOutputInput,
  ParseOutputResult,
  ProbeResult,
} from "../types.js";
import {
  defaultParseOutput,
  execProbe,
  parseVersionLine,
} from "./_helpers.js";

const BINARY = "pi";
const SUBAGENTS = "npm:pi-subagents";

/** Rows of `pi --list-models` (a column table) as `provider/model`. */
export function parsePiModels(output: string): string[] {
  const rows = output.split(/\r?\n/);
  const header = rows.findIndex((l) => /^provider\s+model\s/.test(l));
  if (header === -1) return [];
  return rows.slice(header + 1).flatMap((line) => {
    const [provider, model] = line.trim().split(/\s+/);
    return provider && model ? [`${provider}/${model}`] : [];
  });
}

async function hasSubagents(): Promise<boolean> {
  const dir =
    process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent");
  try {
    const raw = await readFile(path.join(dir, "settings.json"), "utf8");
    const { packages } = JSON.parse(raw) as { packages?: unknown[] };
    return (packages ?? []).some(
      (p) => typeof p === "string" && p.startsWith(SUBAGENTS)
    );
  } catch {
    return false;
  }
}

export const piAdapter: Adapter = {
  name: "pi",
  binary: BINARY,
  supportsReadOnlySandbox: false,
  supportsEphemeralSession: true,
  supportsDisablingMcpServers: false,
  verifiesAuth: false,
  requiresArtifact: true,

  async probe(): Promise<ProbeResult> {
    const r = await execProbe(BINARY, ["--version"], 15000);
    if (r.exitCode === 127) {
      return { installed: false, error: "pi binary not on PATH" };
    }
    return {
      installed: true,
      binaryPath: BINARY,
      version: parseVersionLine(r.stdout || r.stderr),
    };
  },

  async authCheck(): Promise<AuthState> {
    if (!(await hasSubagents())) {
      return {
        authenticated: false,
        detail: `Review skills need subagents. Run: pi install ${SUBAGENTS}`,
      };
    }
    return { authenticated: true, detail: "pi-subagents installed" };
  },

  async listModels(): Promise<ModelList> {
    const r = await execProbe(BINARY, ["--list-models"], 30000);
    return { models: parsePiModels(r.stdout) };
  },

  buildCommand(input: BuildCommandInput): BuildCommandResult {
    // --no-approve: the repo under review must not load its own extensions.
    const argv = ["-p", "--no-session", "--no-approve"];
    if (input.model) {
      argv.push("--model", input.model);
    }
    argv.push("--", input.prompt);
    return { argv, cwd: input.repoPath };
  },

  parseOutput(input: ParseOutputInput): ParseOutputResult {
    return defaultParseOutput(input);
  },
};
