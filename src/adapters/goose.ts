import { readFile } from "node:fs/promises";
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

const BINARY = "goose";

export const gooseAdapter: Adapter = {
  name: "goose",
  binary: BINARY,
  supportsReadOnlySandbox: false,
  supportsEphemeralSession: true,
  supportsDisablingMcpServers: false,
  verifiesAuth: false,
  requiresArtifact: true,

  async probe(): Promise<ProbeResult> {
    const r = await execProbe(BINARY, ["--version"]);
    if (r.exitCode === 127) {
      return { installed: false, error: "goose binary not on PATH" };
    }
    return {
      installed: true,
      binaryPath: BINARY,
      version: parseVersionLine(r.stdout || r.stderr),
    };
  },

  async authCheck(): Promise<AuthState> {
    if (process.env.GOOSE_PROVIDER) {
      return { authenticated: true, detail: "GOOSE_PROVIDER set" };
    }
    const configHome =
      process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
    try {
      const raw = await readFile(
        path.join(configHome, "goose", "config.yaml"),
        "utf8"
      );
      if (/^(active_provider|GOOSE_PROVIDER):\s*\S/m.test(raw)) {
        return { authenticated: true, detail: "goose provider configured" };
      }
    } catch {
      // no config
    }
    return { authenticated: false, detail: "Run `goose configure` first." };
  },

  buildCommand(input: BuildCommandInput): BuildCommandResult {
    const argv = ["run", "--no-session", "-q"];
    if (input.model) {
      const { provider, model } = splitModel(input.model);
      if (provider) argv.push("--provider", provider);
      argv.push("--model", model);
    }
    argv.push("-t", input.prompt);
    // GOOSE_MODE=auto: headless runs cannot answer approval prompts.
    return { argv, cwd: input.repoPath, env: { GOOSE_MODE: "auto" } };
  },

  parseOutput(input: ParseOutputInput): ParseOutputResult {
    return defaultParseOutput(input);
  },
};
