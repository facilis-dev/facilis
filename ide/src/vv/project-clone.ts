// Cloning a repository with real git over the IDE's stateless proxy (D-079).
//
// This is the import half of real git: unlike the REST importer (D-073/D-074) the
// clone keeps .git, so history, branches and the Source Control panel work on the
// project immediately. It needs the proxy because the hosts send no CORS headers on
// their git endpoints; when the deployment has none, the caller falls back to the
// REST importer (or offers nothing, in a managed build).
//
// Split from project-import.ts so each file stays under the 300-line limit; the
// controller-facing flow (new project dir, manifest, open) mirrors importFilesAsProject.

import { toast } from "sonner";
import { t } from "@/i18n";
import type { ProjectImportHost } from "./project-import";
import { synthesizeManifest } from "./project-import";
import { errText } from "./errors";
import type { FileTree } from "./file-tree";
import { createGitFs } from "./git-fs";
import { isProxyAuthRequired } from "./git-http";
import { cloneRepo, probeProxy, proxyBase, type Credentials } from "./git-remote";
import type { KernelBridge } from "./kernel";
import { normDir } from "./path-utils";
import { withIdeOrigin } from "./project-manifest";
import { projectName } from "./project-name";
import { scaffoldUi } from "./scaffold-ui";

export interface CloneOptions {
  /** Token for a private repository: per clone, never stored (D-073's rule). */
  credentials?: Credentials;
  /** Git's own phases ("Receiving objects", "Resolving deltas", …). */
  onProgress?: (phase: string, loaded: number, total: number) => void;
}

/** Whether this deployment can clone with real git (proxy configured AND answering). */
export async function gitAvailable(): Promise<boolean> {
  const base = proxyBase();
  return base !== null && (await probeProxy(base));
}

async function freeDirFor(name: string, host: ProjectImportHost): Promise<string> {
  const base = host.slug(name);
  let dir = host.defaultDirFor(base);
  let n = 2;
  while (await host.validateNewDir(dir)) {
    dir = host.defaultDirFor(base + "-" + n++);
    if (n > 50) break;
  }
  return dir;
}

/**
 * Clone `url` into a new project and open it. Returns false when the deployment has
 * no working proxy: that is a "not available here", not a failure, so the dialog can
 * fall back to the REST import without a scary toast. Throws when the proxy demands
 * a token (D-208): the dialog must stay open on the token field, not downgrade.
 */
export async function cloneIntoProject(
  bridge: KernelBridge,
  host: ProjectImportHost,
  url: string,
  opts: CloneOptions = {},
): Promise<boolean> {
  if (!host.kernelReady()) {
    toast.error("Kernel is still starting — try again in a moment.");
    return false;
  }
  if (!(await gitAvailable())) return false;

  const name = projectName(url);
  const root = await freeDirFor(name, host);
  await bridge.request("vv-mkdirp", { path: root });
  try {
    await cloneRepo({
      fs: createGitFs(bridge),
      dir: normDir(root),
      url,
      credentials: opts.credentials,
      onProgress: opts.onProgress,
    });
  } catch (err) {
    if (isProxyAuthRequired(err)) {
      // The proxy refuses anonymous git traffic by default (D-208): say why a
      // token is needed and rethrow, so the dialog keeps the token field in
      // reach instead of silently falling back to the REST importer.
      toast.error(t("clone.proxyAuthRequiredTitle"), {
        description: t("clone.proxyAuthRequiredDescription"),
      });
      throw new Error(t("clone.proxyAuthRequiredDescription"), { cause: err });
    }
    toast.error(t("clone.failed", { error: errText(err) }));
    return false;
  }

  // Read the cloned tree through the kernel (same bulk read export uses) so the run
  // manifest can be synthesized without a second git walk.
  const m = await bridge.request("vv-read-tree", { root: normDir(root) });
  const files = m.ok ? ((m.files as FileTree) ?? []) : [];
  const synthesized = synthesizeManifest(files, name);
  const manifest = synthesized === null ? null : withIdeOrigin(synthesized);
  if (manifest !== null) {
    host.registerManifest(root, manifest);
    bridge.post("vv-register-project", { dir: root, manifest, title: name });
  }
  host.registerProjectMeta({ rootPath: root, template: null });
  host.openFolder(root);
  const openTarget =
    manifest?.entry || files.find((f) => f.path === "package.json")?.path || files[0]?.path;
  if (openTarget) void host.openFile(root + "/" + openTarget);
  host.status("cloned " + name);
  toast.success("Cloned " + name, {
    description: files.length + " files — full git history in .git",
  });
  if (manifest === null) {
    // An empty or README-only repository: the clone is fine, there is just no project in
    // it yet. Open the template picker instead of leaving the user with an empty editor
    // (D-080); the .git and the remote stay, so the publish is a normal push.
    toast.info(t("clone.emptyTitle"), {
      description: t("clone.emptyDescription"),
      duration: 15000,
      action: {
        label: t("clone.emptyAction"),
        onClick: () => scaffoldUi.open(root),
      },
    });
  }
  return true;
}
