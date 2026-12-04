// A freshly created project must reach the chat with a clean tree (#289, D-181): the IDE
// commits the scaffold, then runs an install that writes files nobody edited. The templates'
// .gitignore has to cover exactly that output, or the clean-tree checkpoint pauses the first
// AI write for install state.
//
// Real templates, real git: write the scaffold the IDE writes, commit it, run an install's
// writes into the tree, and assert the walk reports nothing.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import git from "isomorphic-git";
import { describe, expect, it } from "vitest";
import { FACILIS_TEMPLATES } from "./templates";

/** What an install leaves at the project root and in the dev-server cache. */
const INSTALL_OUTPUT: Record<string, string> = {
  "package-lock.json": '{ "lockfileVersion": 3 }\n',
  ".vite-cache/deps/react.js": "export default {};\n",
  "node_modules/react/index.js": "module.exports = {};\n",
  ".output/server/index.mjs": "export {};\n",
};

/** The paths the walk reports for a tree built from the scaffold, then installed into. */
async function untrackedAfterInstall(
  files: Record<string, string>,
  output: Record<string, string>,
): Promise<string[]> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-output-"));
  const write = (name: string, content: string) => {
    const abs = path.join(dir, name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  };
  for (const [name, content] of Object.entries(files)) write(name, content);
  await git.init({ fs, dir, defaultBranch: "main" });
  // force: the scaffold ships ignored-but-needed files (.facilis/facilis.app.json).
  await git.add({ fs, dir, filepath: Object.keys(files), force: true });
  await git.commit({
    fs,
    dir,
    message: "chore: create project",
    author: { name: "Facilis IDE", email: "ide@facilis.local" },
  });
  for (const [name, content] of Object.entries(output)) write(name, content);
  const matrix = await git.statusMatrix({ fs, dir });
  return matrix
    .filter(([, head, workdir, stage]) => !(head === workdir && workdir === stage))
    .map(([filepath]) => String(filepath))
    .sort();
}

describe("template install output", () => {
  for (const descriptor of FACILIS_TEMPLATES) {
    it(`${descriptor.key}: an install leaves nothing for the clean-tree gate`, async () => {
      const template = await descriptor.load();
      expect(await untrackedAfterInstall(template.files, INSTALL_OUTPUT)).toEqual([]);
    }, 60_000);
  }
});
