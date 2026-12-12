#!/usr/bin/env node
/**
 * One file per decision: legacy `docs/decisions/D-0NN-<slug>.md`, new
 * `docs/decisions/D-YYYYMMDD-<slug>.md` (UTC creation date).
 *
 * The log used to be a single appended file, then one file per decision with a sequential number
 * and a committed index. Parallel branches still collided: both took the same "next" number, and
 * every pair of PRs conflicted on the regenerated index. New decisions therefore carry a date
 * instead of a counter (no shared allocator to race on), and the index is generated locally and
 * gitignored — it is never a merge surface. This gate keeps the IDs honest: a duplicate is a silent
 * ambiguity, not a merge error. Legacy D-0NN files keep their numbers and continuity check.
 *
 * Usage:
 *   node scripts/check-decisions.mjs           validate the decision files
 *   node scripts/check-decisions.mjs --write   regenerate the local (gitignored) index
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Directory holding one file per decision, relative to the repository root. */
export const DECISIONS_DIR = "docs/decisions";
/** Local-only generated index of that directory (gitignored, never committed). */
export const INDEX_NAME = "README.md";
/**
 * Numbers the check may see missing: D-104 was skipped and D-109 was never written, both before
 * the split; the rest were superseded and deleted in the 2026-12 documentation cleanup. D-099 was
 * deleted when the elevation stopped switching Postgres role: the current contract is
 * D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role, and the log's
 * resolved list still resolves the ID for the documents that cite it as history.
 */
export const ALLOWED_GAPS = new Set([
  17, 22, 28, 41, 55, 67, 85, 87, 99, 104, 109, 151, 163, 191, 234,
]);

const FILE_PATTERN = /^(D-(\d{3}|\d{8})-([a-z0-9]+(?:-[a-z0-9]+)*))\.md$/;
const HEADING_PATTERN = /^# (D-\S+) — (.+)$/;
const STATUS_PATTERN = /^\*\*Status:\*\* ([a-z]+)\b(.*)$/;
const DATE_PATTERN = /\((\d{4}-\d{2}-\d{2})/;
const DATE_WITHOUT_PARENS_PATTERN = /(\d{4}-\d{2}-\d{2})/;
const STATUSES = new Set(["accepted", "superseded", "open", "resolved", "root"]);
const SLUG_LIMIT = 70;

/** A D-YYYYMMDD ID must carry a real calendar date. */
function isRealDate(digits) {
  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** kebab-case of a decision title: the suffix of its file name. */
export function slugify(title) {
  const kebab = title
    .toLowerCase()
    .replace(/[`*_"']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (kebab.length <= SLUG_LIMIT) return kebab || "decision";
  const head = kebab.slice(0, SLUG_LIMIT);
  const boundary = head.lastIndexOf("-");
  return (boundary > 0 ? head.slice(0, boundary) : head).replace(/-+$/, "");
}

function firstStatus(lines) {
  for (const line of lines.slice(1, 5)) {
    const match = STATUS_PATTERN.exec(line);
    if (match) return { status: match[1], rest: match[2] };
  }
  return null;
}

function parseDecision(file, text, errors) {
  const match = FILE_PATTERN.exec(file);
  if (!match) {
    errors.push(`${file}: the name must be D-0NN-<slug>.md or D-YYYYMMDD-<slug>.md`);
    return null;
  }
  const [, stem, digits, slug] = match;
  const dated = digits.length === 8;
  if (dated && !isRealDate(digits)) {
    errors.push(`${file}: ${digits} is not a real YYYYMMDD date`);
    return null;
  }
  const id = dated ? stem : `D-${digits}`;
  const lines = text.split("\n");
  const heading = HEADING_PATTERN.exec(lines[0] ?? "");
  if (!heading) {
    errors.push(`${file}: the first line must be "# ${id} — title"`);
    return null;
  }
  if (heading[1] !== id)
    errors.push(`${file}: the heading says ${heading[1]}, the name says ${id}`);
  const title = heading[2].trim();
  if (slugify(title) !== slug) errors.push(`${file}: the slug of "${title}" is ${slugify(title)}`);
  const status = firstStatus(lines);
  if (!status) {
    errors.push(`${file}: no "**Status:** …" line in the first five lines`);
    return null;
  }
  if (!STATUSES.has(status.status)) {
    errors.push(
      `${file}: unknown status "${status.status}" (accepted, superseded, open, resolved, root)`,
    );
  }
  const dateMatch = DATE_PATTERN.exec(status.rest) ?? DATE_WITHOUT_PARENS_PATTERN.exec(status.rest);
  return {
    id,
    number: dated ? null : Number(digits),
    title,
    slug,
    status: status.status,
    date: dateMatch?.[1] ?? null,
    file,
  };
}

/** Every decision file in `dir`, plus the problems found while reading them. */
export function collectDecisions(dir) {
  const errors = [];
  const names = readdirSync(dir)
    .filter((name) => name !== INDEX_NAME && !name.startsWith("."))
    .toSorted();
  const entries = [];
  for (const name of names) {
    if (!name.endsWith(".md")) {
      errors.push(
        `${name}: only decision files and the generated ${INDEX_NAME} live in ${DECISIONS_DIR}`,
      );
      continue;
    }
    const parsed = parseDecision(name, readFileSync(join(dir, name), "utf8"), errors);
    if (parsed) entries.push(parsed);
  }
  const ordered = entries.toSorted((a, b) => {
    if (a.number !== null && b.number !== null) return a.number - b.number;
    if (a.number !== null) return -1;
    if (b.number !== null) return 1;
    return a.id.localeCompare(b.id);
  });
  return { entries: ordered, errors };
}

/** Problems with the IDs: a duplicate is an ambiguity; legacy numbers also keep continuity. */
export function validateNumbering(entries) {
  const errors = [];
  const seen = new Map();
  for (const entry of entries) {
    const other = seen.get(entry.id);
    if (other) {
      errors.push(`${entry.id} is used twice: ${other.file} and ${entry.file}`);
      continue;
    }
    seen.set(entry.id, entry);
  }
  let expected = 1;
  const numbers = entries
    .filter((entry) => entry.number !== null)
    .map((entry) => entry.number)
    .toSorted((a, b) => a - b);
  for (const number of numbers) {
    if (number > expected && !ALLOWED_GAPS.has(expected)) {
      const from = `D-${String(expected).padStart(3, "0")}`;
      errors.push(`${from} is missing (numbers run ${expected}→${number} with a hole)`);
    }
    expected = number + 1;
  }
  return errors;
}

function cell(value) {
  return value.replace(/\|/g, "\\|");
}

/** The generated index: a table of every decision, oldest first. */
export function renderIndex(entries) {
  const rows = entries.map(
    (entry) =>
      `| [${entry.id}](./${entry.file}) | ${cell(entry.title)} | ${entry.status} | ${entry.date ?? "—"} |`,
  );
  return [
    "<!-- Generated by `node scripts/check-decisions.mjs --write`: edit the decision files, not this table. -->",
    "",
    "# Decision index",
    "",
    `${entries.length} decisions, one file each (` +
      "`D-0NN-<slug>.md`" +
      ` legacy, ` +
      "`D-YYYYMMDD-<slug>.md`" +
      ` new). The reading guide and the`,
    "open items are in [`../DECISIONS.md`](../DECISIONS.md); a `D-…` reference anywhere resolves to",
    "the file whose name starts with that ID. Generated locally by `pnpm decisions:index`;",
    "gitignored — never commit this file.",
    "",
    "| ID | Decision | Status | Date |",
    "|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

/** Check the directory, or write its index. Returns the process exit code. */
export function main(argv = [], cwd = process.cwd()) {
  const dir = resolve(cwd, DECISIONS_DIR);
  const write = argv.includes("--write");
  const { entries, errors } = collectDecisions(dir);
  errors.push(...validateNumbering(entries));
  if (errors.length) return report(errors);
  if (write) {
    writeFileSync(join(dir, INDEX_NAME), renderIndex(entries));
    console.log(`decisions: wrote ${INDEX_NAME} for ${entries.length} decision(s)`);
    return 0;
  }
  console.log(`decisions: ok (${entries.length} decision(s))`);
  return 0;
}

function report(errors) {
  for (const error of errors) console.error(`✗ ${error}`);
  console.error(`${errors.length} problem(s) in ${DECISIONS_DIR}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
