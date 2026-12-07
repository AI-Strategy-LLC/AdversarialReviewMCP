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

describe("upsertServer — existing customised entry", () => {
  it("kilo: keeps user settings and only repoints the command", () => {
    const source = JSON.stringify({ mcp: { [NAME]: {
      type: "local", command: ["node", "/old.js"], enabled: false, timeout: 7_200_000,
      environment: { ADVERSARIAL_REVIEW_ALLOWLIST: "/code" },
    } } });
    expect(parseJsonc(upsertServer("kilo", source, BUNDLE)).mcp[NAME]).toEqual({
      type: "local", command: ["node", BUNDLE], enabled: false, timeout: 7_200_000,
      environment: { ADVERSARIAL_REVIEW_ALLOWLIST: "/code" },
    });
  });

  it("crush: leaves a minified, already correct file untouched", () => {
    const source = JSON.stringify(JSON.parse(upsertServer("crush", "", BUNDLE)));
    expect(upsertServer("crush", source, BUNDLE)).toBe(source);
  });

  it("goose: keeps user settings and only repoints the command", () => {
    const source = `extensions:\n  ${NAME}:\n    enabled: false\n    cmd: node\n    args:\n      - /old.js\n    envs:\n      A: b\n`;
    const entry = parseYaml(upsertServer("goose", source, BUNDLE)).extensions[NAME];
    expect(entry).toMatchObject({ enabled: false, envs: { A: "b" }, args: [BUNDLE], type: "stdio" });
  });
});

describe("upsertServer — YAML leaves other text byte for byte", () => {
  const source = [
    "# top",
    "mcp_servers:",
    "  other:",
    "    id: 1234567890123456789   # big",
    "    mode: 0755",
    "",
    "# next section",
    "after:",
    "  x: 1e3",
    "",
  ].join("\n");

  it("only inserts lines into an existing section", () => {
    const out = upsertServer("hermes", source, BUNDLE);
    const added = out.split("\n");
    for (const line of source.split("\n")) {
      expect(added).toContain(line);
    }
    expect(out.indexOf(NAME)).toBeLessThan(out.indexOf("# next section"));
    expect(parseYaml(out).mcp_servers[NAME].command).toBe("node");
    expect(upsertServer("hermes", out, BUNDLE)).toBe(out);
  });

  it("fills an empty section", () => {
    for (const empty of ["extensions: {}\nb: 1\n", "extensions:\nb: 1\n"]) {
      const out = parseYaml(upsertServer("goose", empty, BUNDLE));
      expect(out.b).toBe(1);
      expect(out.extensions[NAME].cmd).toBe("node");
    }
  });

  it("refuses rather than write a broken file", () => {
    for (const odd of ["- a\n- b\n", "  a: 1\n", "a: 1\n...\n"]) {
      expect(() => upsertServer("goose", odd, BUNDLE)).toThrow(/by hand/);
    }
  });
});
