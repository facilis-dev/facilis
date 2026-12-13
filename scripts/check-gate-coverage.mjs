#!/usr/bin/env node
// Every tracked source file must be paired with a gate that fails when it breaks (issue #352):
// a TypeScript file some tsconfig program typechecks, a test file some Vitest project runs, a
// file oxlint reads. A move between folders used to leave a file outside every gate while the
// suite stayed green — the failure mode the analyzer gates keep paying for.
//
//   node scripts/check-gate-coverage.mjs
//
// Deliberate exceptions live, with a reason, in gate-coverage-allowlist.json: a new file is never
// silently exempt. Prettier is deliberately not part of the gate set (the last report line says
// so), so formatting drift is never mistaken for coverage.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { workspaceGlobs } from "./release-check.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ALLOWLIST_FILE = path.join(import.meta.dirname, "gate-coverage-allowlist.json");
/** Files a gate can compile or run. Markdown, JSON and assets are documentation, not source. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const TYPESCRIPT_FILE = /\.(?:ts|tsx|mts|cts)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

const REGEXP_CACHE = new Map();
const RELATIVE = new Map();

function relative(absolute) {
  let value = RELATIVE.get(absolute);
  if (value === undefined) {
    value = path.relative(ROOT, absolute).split(path.sep).join("/");
    RELATIVE.set(absolute, value);
  }
  return value;
}

/** A small glob matcher: `**` spans directories, `*` and `?` do not. */
function globRegExp(pattern) {
  let regexp = REGEXP_CACHE.get(pattern);
  if (regexp !== undefined) return regexp;
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "*" && pattern[index + 1] === "*") {
      index += 1;
      if (pattern[index + 1] === "/") {
        index += 1;
        source += "(?:[^/]+/)*";
      } else {
        source += ".*";
      }
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  regexp = new RegExp("^" + source + "$");
  REGEXP_CACHE.set(pattern, regexp);
  return regexp;
}

export function globMatches(file, pattern) {
  return globRegExp(pattern).test(file);
}

function trackedFiles() {
  const result = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error("git ls-files failed: " + (result.stderr || result.stdout || "").trim());
  }
  return result.stdout.split("\0").filter((file) => file.length > 0);
}

/** The workspace member directories, from the globs pnpm-workspace.yaml declares. */
function workspaceMembers() {
  const members = [];
  for (const glob of workspaceGlobs(ROOT)) {
    const base = glob.replace(/\/\*$/, "");
    const absolute = path.join(ROOT, base);
    if (!fs.existsSync(absolute)) continue;
    if (!glob.endsWith("/*")) {
      members.push(base);
      continue;
    }
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      if (entry.isDirectory()) members.push(path.posix.join(base, entry.name));
    }
  }
  return members;
}

/** The project's own compiler: the first installed workspace member that declares TypeScript. */
function compilerBinary(members) {
  for (const member of members) {
    const manifest = path.join(ROOT, member, "package.json");
    if (!fs.existsSync(manifest)) continue;
    const parsed = JSON.parse(fs.readFileSync(manifest, "utf8"));
    if (parsed.devDependencies?.typescript === undefined) continue;
    const binary = path.join(ROOT, member, "node_modules", ".bin", "tsc");
    if (fs.existsSync(binary)) return binary;
  }
  throw new Error(
    "no installed workspace member declares typescript; run pnpm install before this check",
  );
}

/** `tsc -p <config> --showConfig`: the exact file list TypeScript would compile. */
function showConfig(binary, configPath) {
  const result = spawnSync(binary, ["-p", configPath, "--showConfig"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      "tsc --showConfig failed for " +
        relative(configPath) +
        ": " +
        (result.stderr || result.stdout || "").trim(),
    );
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error("cannot parse the --showConfig output of " + relative(configPath));
  }
}

/** The program of one config, following its project references (a solution file has no files). */
function programFiles(binary, configPath, files) {
  const config = showConfig(binary, configPath);
  const directory = path.dirname(configPath);
  for (const file of config.files ?? []) files.add(relative(path.resolve(directory, file)));
  for (const reference of config.references ?? []) {
    const target = path.resolve(directory, reference.path);
    const referenced =
      fs.existsSync(target) && fs.statSync(target).isDirectory()
        ? path.join(target, "tsconfig.json")
        : target;
    programFiles(binary, referenced, files);
  }
  return files;
}

function typecheckCoverage(members) {
  const binary = compilerBinary(members);
  const files = new Set();
  const programs = [];
  for (const member of members) {
    const configPath = path.join(ROOT, member, "tsconfig.json");
    if (!fs.existsSync(configPath)) continue;
    programs.push(member);
    programFiles(binary, configPath, files);
  }
  return { files, programs };
}

/** The test include patterns of one Vitest config; null means Vitest's default (every test file). */
export function includePatterns(configFile, text) {
  const block = /include:\s*\[([^\]]*)\]/.exec(text);
  if (block === null) return null;
  const patterns = [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  if (patterns.length === 0)
    throw new Error(configFile + ": cannot read the test include patterns");
  return patterns;
}

/** One project per Vitest config: the directory its patterns are relative to, plus the patterns. */
function testProjects(members) {
  const configs = [
    // scripts/ is not a workspace member: its config sets the repository as the Vitest root.
    { configFile: "scripts/vitest.config.ts", root: "" },
    ...members.map((member) => ({
      configFile: path.posix.join(member, "vitest.config.ts"),
      root: member,
    })),
  ];
  const projects = [];
  for (const { configFile, root } of configs) {
    const absolute = path.join(ROOT, configFile);
    if (!fs.existsSync(absolute)) continue;
    const include = includePatterns(configFile, fs.readFileSync(absolute, "utf8"));
    projects.push({ configFile, root, include });
  }
  return projects;
}

export function testCovers(projects, file) {
  return projects.some((project) => {
    if (project.root !== "" && !file.startsWith(project.root + "/")) return false;
    const local = project.root === "" ? file : file.slice(project.root.length + 1);
    if (project.include === null) return TEST_FILE.test(local);
    return project.include.some((pattern) => globMatches(local, pattern));
  });
}

function lintIgnorePatterns() {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, ".oxlintrc.json"), "utf8"));
  return config.ignorePatterns ?? [];
}

function readAllowlist() {
  if (!fs.existsSync(ALLOWLIST_FILE)) return { typecheck: [], tests: [], unaccounted: [] };
  const allowlist = JSON.parse(fs.readFileSync(ALLOWLIST_FILE, "utf8"));
  return { typecheck: [], tests: [], unaccounted: [], ...allowlist };
}

function allowlisted(allowlist, kind, file) {
  return (allowlist[kind] ?? []).some((entry) =>
    entry.paths.some((pattern) => globMatches(file, pattern)),
  );
}

const PROBLEM_TEXT = {
  typecheck: "no tsconfig program typechecks it",
  tests: "no Vitest project runs it",
  unaccounted: "no gate covers it (not typechecked, not tested, not linted)",
};

function report(files, source, coverage, allowlist) {
  const problems = [];
  const linted = new Set(
    source.filter((file) => !coverage.lintIgnores.some((pattern) => globMatches(file, pattern))),
  );
  for (const file of source) {
    const typechecked = coverage.typechecked.has(file);
    const tested = TEST_FILE.test(file) && testCovers(coverage.testProjects, file);
    const isLinted = linted.has(file);
    for (const kind of ["typecheck", "tests", "unaccounted"]) {
      if (kind === "typecheck" && (!TYPESCRIPT_FILE.test(file) || typechecked)) continue;
      if (kind === "tests" && (!TEST_FILE.test(file) || tested)) continue;
      if (kind === "unaccounted" && (typechecked || tested || isLinted)) continue;
      if (allowlisted(allowlist, kind, file)) continue;
      problems.push({ file, kind });
    }
  }

  const testFiles = source.filter((file) => TEST_FILE.test(file));
  console.log(
    "check-gate-coverage: " + files.length + " tracked files, " + source.length + " source files",
  );
  console.log(
    "  typecheck: " +
      coverage.typechecked.size +
      " files in " +
      coverage.programs.length +
      " programs",
  );
  console.log(
    "  tests: " +
      testFiles.filter((file) => testCovers(coverage.testProjects, file)).length +
      " test files in " +
      coverage.testProjects.length +
      " projects",
  );
  console.log(
    "  lint: " +
      linted.size +
      " files (" +
      coverage.lintIgnores.length +
      " ignore patterns in .oxlintrc.json)",
  );
  console.log(
    "format:check is NOT part of the gate set: no gate runs Prettier, so formatting drift is not caught here.",
  );
  if (problems.length === 0) {
    console.log("ok: every tracked source file is paired with a gate");
    return 0;
  }
  console.error("gate coverage: " + problems.length + " tracked source file(s) escaped a gate:");
  for (const problem of problems) {
    console.error("  [" + problem.kind + "] " + problem.file + " — " + PROBLEM_TEXT[problem.kind]);
  }
  console.error(
    "Add the gate, or record the deliberate exception in scripts/gate-coverage-allowlist.json (with a reason).",
  );
  return 1;
}

function main() {
  const files = trackedFiles();
  const source = files.filter((file) => SOURCE_FILE.test(file));
  const members = workspaceMembers();
  const typecheck = typecheckCoverage(members);
  const coverage = {
    typechecked: typecheck.files,
    programs: typecheck.programs,
    testProjects: testProjects(members),
    lintIgnores: lintIgnorePatterns(),
  };
  return report(files, source, coverage, readAllowlist());
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exit(main());
  } catch (error) {
    console.error(
      "check-gate-coverage: " + (error instanceof Error ? error.message : String(error)),
    );
    process.exit(2);
  }
}
