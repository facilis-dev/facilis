// Catalogue edits for a scaffolded page (issue #264, rule 13/D-218).
//
// The keys are inserted into the file's TEXT, not by re-serialising the parsed object: the
// catalogues are hand-formatted and one shipped example carries a duplicate key, so a
// parse→stringify round trip would silently drop a line the user wrote. Insertion keeps every
// existing byte, adds a comma where JSON now needs one, and groups the key beside its siblings.

import { refused, type ScaffoldAttempt } from "./scaffold-types";

const KEY_LINE = /^(\s*)"((?:[^"\\]|\\.)*)"\s*:/;

interface KeyLine {
  readonly index: number;
  readonly key: string;
  readonly indent: string;
}

function keyLines(lines: readonly string[]): KeyLine[] {
  const found: KeyLine[] = [];
  for (const [index, line] of lines.entries()) {
    const match = KEY_LINE.exec(line);
    if (match?.[2] === undefined) continue;
    found.push({ index, key: match[2], indent: match[1] ?? "  " });
  }
  return found;
}

function formatted(indent: string, key: string, value: string): string {
  return indent + JSON.stringify(key) + ": " + JSON.stringify(value);
}

/** The catalogue with `entries` added; keys already present are left untouched. */
export function insertLocaleKeys(
  text: string,
  entries: Readonly<Record<string, string>>,
): ScaffoldAttempt<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refused(
      "invalid-catalogue",
      "the locale catalogue is not valid JSON; fix it, then retry the scaffold.",
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return refused("invalid-catalogue", "a locale catalogue must be a JSON object of keys.");
  }
  const existing = new Set(Object.keys(parsed));
  const missing = Object.entries(entries)
    .filter(([key]) => !existing.has(key))
    .toSorted((left, right) => left[0].localeCompare(right[0]));
  if (missing.length === 0) return { ok: true, value: text };

  const output = text.split("\n");
  const found = keyLines(output);
  if (found.length === 0) {
    const opening = output.findIndex((line) => line.trim().startsWith("{"));
    if (opening < 0) {
      return refused("invalid-catalogue", "a locale catalogue must be a JSON object of keys.");
    }
    const added = missing.map(
      ([key, value], index) =>
        formatted("  ", key, value) + (index === missing.length - 1 ? "" : ","),
    );
    output.splice(opening + 1, 0, ...added);
    return { ok: true, value: output.join("\n") };
  }

  const lastKey = found.at(-1)?.index ?? 0;
  // A key joins its own top-level group (app.title beside app.title), else the object's tail.
  const groups = new Map<number, readonly [string, string][]>();
  for (const [key, value] of missing) {
    const prefix = key.split(".")[0] ?? key;
    const sibling = found.findLast((line) => (line.key.split(".")[0] ?? line.key) === prefix);
    const at = sibling?.index ?? lastKey;
    groups.set(at, [...(groups.get(at) ?? []), [key, value]]);
  }

  // Ascending order keeps the earlier target indexes valid while the later ones shift down.
  let shift = 0;
  for (const at of [...groups.keys()].toSorted((left, right) => left - right)) {
    const group = groups.get(at) ?? [];
    const anchor = found.find((line) => line.index === at);
    const indent = anchor?.indent ?? found.at(-1)?.indent ?? "  ";
    const isObjectTail = at === lastKey;
    const added = group.map(
      ([key, value], index) =>
        formatted(indent, key, value) + (isObjectTail && index === group.length - 1 ? "" : ","),
    );
    const anchorText = output[at + shift] ?? "";
    if (!anchorText.trimEnd().endsWith(",")) output[at + shift] = anchorText + ",";
    output.splice(at + shift + 1, 0, ...added);
    shift += added.length;
  }
  return { ok: true, value: output.join("\n") };
}
