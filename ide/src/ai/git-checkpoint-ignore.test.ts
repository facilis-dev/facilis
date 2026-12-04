// The clean-tree gate's own walk, against a real repository (#301, D-181).
//
// The template tests assert what the scaffold ships; this one asserts the rule the gate
// applies to it: isomorphic-git reports an untracked path the project's .gitignore covers
// only when the ignore file is missing, so the walk the chat reads must agree with git —
// ignored install output is not "work", while a tracked edit and an un-ignored new file
// still pause the turn. It drives createGitCheckpoint (not the git CLI): that is the code
// path the write tools actually consult.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import git from "isomorphic-git";
import { afterEach, describe, expect, it } from "vitest";
import type { GitFs } from "@/vv/git-fs";
import type { KernelBridge } from "@/vv/kernel";
import { createGitCheckpoint, type GitCheckpointGit } from "./git-checkpoint";

const AUTHOR = { name: "Facilis IDE", email: "ide@facilis.local" };

let root: string | null = null;

afterEach(() => {
  if (root !== null) fs.rmSync(root, { recursive: true, force: true });
  root = null;
});

function write(name: string, content: string): void {
  if (root === null) throw new Error("fixture not created");
  const abs = path.join(root, name);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

/** Rewrite a tracked file and move its mtime: the walk compares size and mtime. */
function edit(name: string, content: string): void {
  write(name, content);
  if (root === null) return;
  const abs = path.join(root, name);
  const later = new Date(Date.now() + 5_000);
  fs.utimesSync(abs, later, later);
}

/** A committed scaffold: .gitignore covers install output, one app file is tracked. */
async function scaffold(gitignore: string): Promise<string> {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gate-walk-"));
  write(".gitignore", gitignore);
  write("src/app.ts", "export const app = 1;\n");
  await git.init({ fs, dir: root, defaultBranch: "main" });
  await git.add({ fs, dir: root, filepath: [".gitignore", "src/app.ts"], force: true });
  await git.commit({ fs, dir: root, message: "chore: scaffold", author: AUTHOR });
  return root;
}

function safety(dir: string) {
  return createGitCheckpoint(
    {
      bridge: {} as unknown as KernelBridge,
      root: () => dir,
      commit: async () => ({ ok: true }),
      init: async () => ({ ok: true }),
    },
    {
      git: async () => git as unknown as GitCheckpointGit,
      fs: () => ({ promises: fs.promises }) as unknown as GitFs,
    },
  );
}

describe("clean-tree walk and .gitignore", () => {
  it("does not report the install output the scaffold's .gitignore covers", async () => {
    const dir = await scaffold("node_modules/\npackage-lock.json\n.vite-cache/\n");
    write("package-lock.json", '{ "lockfileVersion": 3 }\n');
    write(".vite-cache/deps/react.js", "export default {};\n");
    const snapshot = await safety(dir).readWorktree();
    expect(snapshot.failure).toBeNull();
    expect(snapshot.base).not.toBeNull();
    expect(snapshot.changes).toEqual([]);
  });

  it("still reports an untracked file .gitignore does not cover", async () => {
    const dir = await scaffold("node_modules/\npackage-lock.json\n");
    write("src/bills.ts", "export const bills = 0;\n");
    const snapshot = await safety(dir).readWorktree();
    expect(snapshot.changes).toEqual([{ path: "src/bills.ts", letter: "A" }]);
  });

  it("still reports an edit to a tracked file", async () => {
    const dir = await scaffold("node_modules/\n");
    edit("src/app.ts", "export const app = 222;\n");
    const snapshot = await safety(dir).readWorktree();
    expect(snapshot.changes).toEqual([{ path: "src/app.ts", letter: "M" }]);
  });

  it("reports a tracked file even when a pattern matches its path", async () => {
    // Git's rule: .gitignore only hides UNTRACKED paths. A file committed before the
    // pattern appeared must stay visible, or the gate would silently skip real work.
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gate-walk-"));
    write(".gitignore", "assets/\n");
    write("assets/keep.txt", "one\n");
    await git.init({ fs, dir: root, defaultBranch: "main" });
    await git.add({ fs, dir: root, filepath: [".gitignore", "assets/keep.txt"], force: true });
    await git.commit({ fs, dir: root, message: "chore: scaffold", author: AUTHOR });
    edit("assets/keep.txt", "two, longer\n");
    const snapshot = await safety(root).readWorktree();
    expect(snapshot.changes).toEqual([{ path: "assets/keep.txt", letter: "M" }]);
  });
});
