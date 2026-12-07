import { access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  Adapter,
  AuthState,
  BuildCommandInput,
  BuildCommandResult,
  ParseOutputInput,
  ParseOutputResult,
  ProbeResult,
} from "../types.js";
import {
  defaultParseOutput,
  execProbe,
  parseVersionLine,
  splitModel,
} from "./_helpers.js";

const BINARY = "hermes";

export const hermesAdapter: Adapter = {
  name: "hermes",
  binary: BINARY,
  supportsReadOnlySandbox: false,
  supportsEphemeralSession: false,
  supportsDisablingMcpServers: false,
  verifiesAuth: false,
  requiresArtifact: true,

  async probe(): Promise<ProbeResult> {
    const r = await execProbe(BINARY, ["--version"], 15000);
    if (r.exitCode === 127) {
      return { installed: false, error: "hermes binary not on PATH" };
    }
    return {
      installed: true,
      binaryPath: BINARY,
      version: parseVersionLine(r.stdout || r.stderr),
    };
  },

  async authCheck(): Promise<AuthState> {
    const home = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
    for (const name of ["auth.json", "config.yaml"]) {
      try {
        await access(path.join(home, name));
        return { authenticated: true, detail: `hermes ${name} present` };
      } catch {
        // try next
      }
    }
    return { authenticated: false, detail: "Run `hermes setup` first." };
  },

  buildCommand(input: BuildCommandInput): BuildCommandResult {
    // --yolo: headless runs cannot answer approval prompts.
    // --source tool: keeps reviews out of the user's session list.
    const argv = ["chat", "-Q", "--yolo", "--source", "tool"];
    if (input.model) {
      const { provider, model } = splitModel(input.model);
      if (provider) argv.push("--provider", provider);
      argv.push("-m", model);
    }
    argv.push("-q", input.prompt);
    return { argv, cwd: input.repoPath };
  },

  parseOutput(input: ParseOutputInput): ParseOutputResult {
    return defaultParseOutput(input);
  },
};
