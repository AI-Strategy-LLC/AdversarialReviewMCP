// Add or update one entry of a YAML mapping by splicing text. Re-serialising
// the document would rewrite unrelated values (large ints, octals, comments).
import { isDeepStrictEqual } from "node:util";
import { isMap, parseDocument, stringify } from "yaml";

const BY_HAND = "cannot edit this YAML safely; add the server by hand";

function load(source) {
  const doc = parseDocument(source, { intAsBigInt: true });
  if (doc.errors.length > 0) throw new Error(`config is not valid YAML: ${BY_HAND}`);
  return doc;
}

const block = (value, indent) =>
  stringify(value, { lineWidth: 0 }).replace(/^(?=.)/gm, " ".repeat(indent));

const column = (text, offset) => offset - (text.lastIndexOf("\n", offset - 1) + 1);

/** Offset just after the last content line of a block mapping. */
function endOfMap(text, map) {
  const lines = text.slice(0, map.range[2]).split(/(?<=\n)/);
  while (lines.length && /^\s*(#.*)?\r?\n?$/.test(lines.at(-1))) lines.pop();
  return lines.join("").length;
}

function insert(text, at, addition) {
  const head = text.slice(0, at);
  const gap = head && !head.endsWith("\n") ? "\n" : "";
  return head + gap + addition + text.slice(at);
}

function addToMap(source, map, value) {
  const indent = column(source, map.items[0].key.range[0]);
  return insert(source, endOfMap(source, map), block(value, indent));
}

function updateEntry(source, entryNode, current, wanted) {
  let out = source;
  const missing = {};
  const edits = [];
  for (const [k, v] of Object.entries(wanted)) {
    if (!(k in current)) missing[k] = v;
    else if (!isDeepStrictEqual(current[k], v)) edits.push([entryNode.get(k, true), v]);
  }
  if (Object.keys(missing).length) out = addToMap(out, entryNode, missing);
  // Replace from the end so earlier offsets stay valid. JSON is valid YAML.
  for (const [node, v] of edits.sort((a, b) => b[0].range[0] - a[0].range[0])) {
    const [start, end] = node.range;
    const newline = out.slice(start, end).endsWith("\n") ? "\n" : "";
    out = out.slice(0, start) + JSON.stringify(v) + newline + out.slice(end);
  }
  return out;
}

function splice(source, doc, key, name, entry) {
  const section = doc.get(key, true);
  const fresh = { [key]: { [name]: entry } };
  if (section === undefined) return insert(source, source.length, block(fresh, 0));
  if (isMap(section) && section.items.length && !section.flow) {
    const existing = section.get(name, true);
    if (existing === undefined) return addToMap(source, section, { [name]: entry });
    if (!isMap(existing) || existing.flow) throw new Error(BY_HAND);
    return updateEntry(source, existing, doc.toJS()[key][name], entry);
  }
  // `key:` or `key: {}` — replace the empty value.
  if (section.items?.length || section.value) throw new Error(BY_HAND);
  const [start, end] = section.range;
  const head = source.slice(0, start).replace(/[ \t]+$/, "");
  const body = `\n${block({ [name]: entry }, 2)}`;
  return head + body.replace(/\n$/, "") + source.slice(end).replace(/^(?!\r?\n)/, "\n");
}

/** `merge(current)` returns the wanted entry, given the existing one if any. */
export function upsertYaml(source, key, name, merge) {
  const doc = load(source);
  const before = doc.toJS() ?? {};
  if (typeof before !== "object" || Array.isArray(before)) throw new Error(BY_HAND);
  const current = before[key]?.[name];
  const plain = current && JSON.parse(JSON.stringify(current, (_, v) => (typeof v === "bigint" ? Number(v) : v)));
  const entry = merge(plain);
  if (current && isDeepStrictEqual(plain, entry)) return source;
  const out = splice(source, doc, key, name, entry);
  // Never write a result that changed anything but our entry.
  const result = parseDocument(out, { intAsBigInt: true });
  const expected = parseDocument(stringify(entry), { intAsBigInt: true }).toJS();
  const after = result.errors.length ? undefined : result.toJS();
  const rest = (o) => ({ ...o, [key]: { ...o?.[key], [name]: undefined } });
  if (!after || !isDeepStrictEqual(rest(after), rest(before)) || !isDeepStrictEqual(after[key]?.[name], expected)) {
    throw new Error(BY_HAND);
  }
  return out;
}
