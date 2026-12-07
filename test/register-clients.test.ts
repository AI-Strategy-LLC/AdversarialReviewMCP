import { describe, it, expect } from "vitest";
import { parse as parseJsonc } from "jsonc-parser";
import { parse as parseYaml } from "yaml";
import { upsertServer } from "../bin/edit-mcp-config.mjs";

const BUNDLE = "/b/server.mjs";
const NAME = "adversarial-review";
const FORWARD = "${ADVERSARIAL_REVIEW_ACTIVE}";

const jsonCases = [
  { client: "kilo", key: "mcp", expected: { type: "local", command: ["node", BUNDLE], enabled: true, timeout: 3_600_000 } },
  { client: "crush", key: "mcp", expected: { type: "stdio", command: "node", args: [BUNDLE], timeout: 3600 } },
  { client: "pi", key: "mcpServers", expected: { command: "node", args: [BUNDLE], timeout: 3600 } },
] as const;

describe("upsertServer — JSON clients", () => {
  for (const { client, key, expected } of jsonCases) {
    const source = `{\n  // keep me\n  "${key}": { "other": { "command": "x" } }\n}\n`;

    it(`${client}: adds the server, keeps comments and other servers`, () => {
      const out = upsertServer(client, source, BUNDLE);
      const servers = parseJsonc(out)[key];
      expect(out).toContain("// keep me");
      expect(servers.other).toEqual({ command: "x" });
      expect(servers[NAME]).toMatchObject(expected);
    });

    it(`${client}: is idempotent and accepts an empty file`, () => {
      const once = upsertServer(client, source, BUNDLE);
      expect(upsertServer(client, once, BUNDLE)).toBe(once);
      expect(parseJsonc(upsertServer(client, "", BUNDLE))[key][NAME]).toMatchObject(expected);
    });
  }
});

const yamlCases = [
  { client: "goose", key: "extensions", expected: { type: "stdio", name: NAME, cmd: "node", args: [BUNDLE], enabled: true, timeout: 3600 } },
  { client: "hermes", key: "mcp_servers", expected: { command: "node", args: [BUNDLE], timeout: 3600, env: { ADVERSARIAL_REVIEW_ACTIVE: FORWARD } } },
] as const;

describe("upsertServer — YAML clients", () => {
  for (const { client, key, expected } of yamlCases) {
    const source = `# keep me\n${key}:\n  other:\n    cmd: x\n`;

    it(`${client}: adds the server, keeps comments and other servers`, () => {
      const out = upsertServer(client, source, BUNDLE);
      const servers = parseYaml(out)[key];
      expect(out).toContain("# keep me");
      expect(servers.other).toEqual({ cmd: "x" });
      expect(servers[NAME]).toMatchObject(expected);
    });

    it(`${client}: is idempotent and accepts an empty file`, () => {
      const once = upsertServer(client, source, BUNDLE);
      expect(upsertServer(client, once, BUNDLE)).toBe(once);
      expect(parseYaml(upsertServer(client, "", BUNDLE))[key][NAME]).toMatchObject(expected);
    });
  }

  it("refuses to rewrite a file it cannot parse", () => {
    expect(() => upsertServer("goose", "a: [", BUNDLE)).toThrow();
    expect(() => upsertServer("kilo", "{ nope", BUNDLE)).toThrow();
  });
});
