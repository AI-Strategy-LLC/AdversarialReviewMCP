#!/usr/bin/env node
// Add the adversarial-review server to an MCP client's config file, keeping
// comments and every other setting. Usage:
//   node bin/edit-mcp-config.mjs <client> <config-file> <server-bundle>
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { applyEdits, modify, parse as parseJsonc } from "jsonc-parser";
import { upsertYaml } from "./edit-yaml.mjs";

const NAME = "adversarial-review";
// Reviews may run up to an hour; most clients default to far less.
const TIMEOUT_S = 3600;

const CLIENTS = {
  // https://kilo.ai/docs/automate/mcp/using-in-kilo-code (timeout in ms)
  kilo: {
    format: "json",
    key: "mcp",
    entry: (bundle) => ({ type: "local", command: ["node", bundle], enabled: true, timeout: TIMEOUT_S * 1000 }),
  },
  // https://crush.charm.land/integrations/mcps (timeout in seconds)
  crush: {
    format: "json",
    key: "mcp",
    entry: (bundle) => ({ type: "stdio", command: "node", args: [bundle], timeout: TIMEOUT_S }),
  },
  // https://github.com/nicobailon/pi-mcp-adapter/blob/main/docs/configuration.md
  pi: {
    format: "json",
    key: "mcpServers",
    entry: (bundle) => ({ command: "node", args: [bundle], timeout: TIMEOUT_S }),
  },
  // goose publishes no config schema; checked by loading it in goose 1.62.
  goose: {
    format: "yaml",
    key: "extensions",
    entry: (bundle) => ({ enabled: true, type: "stdio", name: NAME, cmd: "node", args: [bundle], timeout: TIMEOUT_S }),
  },
  // https://hermesagent.com/docs/reference/mcp-config-reference
  // Hermes passes servers a reduced environment, so forward the recursion marker.
  hermes: {
    format: "yaml",
    key: "mcp_servers",
    entry: (bundle) => ({
      command: "node",
      args: [bundle],
      timeout: TIMEOUT_S,
      env: { ADVERSARIAL_REVIEW_ACTIVE: "${ADVERSARIAL_REVIEW_ACTIVE}" },
    }),
  },
};

// An existing entry belongs to the user: only repoint it at the bundle and add
// whatever is missing.
const LAUNCH_KEYS = ["command", "cmd", "args"];

function mergeEntry(current, template) {
  if (!current) return template;
  const merged = { ...template, ...current };
  for (const k of LAUNCH_KEYS) {
    if (k in template) merged[k] = template[k];
  }
  if (template.env) merged.env = { ...template.env, ...current.env };
  return merged;
}

function upsertJson(source, key, entry) {
  const text = source.trim() ? source : "{}\n";
  const errors = [];
  const parsed = parseJsonc(text, errors, { allowTrailingComma: true });
  if (errors.length > 0) throw new Error("config is not valid JSON/JSONC");
  const current = parsed?.[key]?.[NAME];
  const wanted = mergeEntry(current, entry);
  const formattingOptions = { insertSpaces: true, tabSize: 2 };
  const set = (into, jsonPath, value) =>
    applyEdits(into, modify(into, jsonPath, value, { formattingOptions }));
  if (!current) return set(text, [key, NAME], wanted);
  return Object.entries(wanted)
    .filter(([k, v]) => !isDeepStrictEqual(current[k], v))
    .reduce((out, [k, v]) => set(out, [key, NAME, k], v), source);
}

export function upsertServer(client, source, bundlePath) {
  const spec = CLIENTS[client];
  if (!spec) throw new Error(`unknown client: ${client}`);
  const entry = spec.entry(bundlePath);
  if (spec.format === "json") return upsertJson(source, spec.key, entry);
  return upsertYaml(source, spec.key, NAME, (current) => mergeEntry(current, entry));
}

function main([client, file, bundle]) {
  if (!client || !file || !bundle) {
    throw new Error("usage: edit-mcp-config.mjs <client> <config-file> <server-bundle>");
  }
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const after = upsertServer(client, before, bundle);
  if (after === before) return console.log(`    ${file} already up to date`);
  if (before) copyFileSync(file, `${file}.bak-${Date.now()}`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, after);
  console.log(`    updated ${file}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2));
}
