// Build-time deployment loading and artifact emission (D-063/D-064).
//
// Lives outside src/ because it is Node code (fs, crypto, process): the app bundle must
// never import it. vite.config.ts registers deploymentPlugin(); the app reads the
// compiled profile through src/deploy/current.ts.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import type { Plugin, ResolvedConfig } from "vite";
import {
  renderEnvironment,
  renderHeaders,
  renderMirrorAllowlist,
  renderProjectNpmrc,
  rewriteRegistryHint,
  type ArtifactInput,
} from "./src/deploy/artifacts.ts";
import { DEPLOYMENT_CONFIG_ENV, deploymentFromEnv } from "./src/deploy/load.ts";
import { PROVIDER_BASE_URLS } from "./src/deploy/provider-hosts.ts";
import type { ResolvedDeployment } from "./src/deploy/types.ts";
import { readPackageMinimums } from "./build/package-minimums.ts";
import { gitProxyDevPlugin } from "./vite.git-proxy.ts";
import { egressProxyDevPlugin } from "./vite.egress-proxy.ts";

const ENV_VERSION = "FACILIS_ENV_VERSION";

/** The virtual modules a managed build substitutes for the import implementation (D-063). */
const GIT_IMPORT_OFF = "\0facilis:git-import-off";
const GIT_IMPORT_STUB = [
  "// Compiled out: this deployment allows no repository import (D-063).",
  'export function fetchGitRepo() { return Promise.reject(new Error("git import disabled")); }',
].join("\n");

const GIT_PUSH_OFF = "\0facilis:git-push-off";
const GIT_PUSH_STUB = [
  "// Compiled out: this deployment allows no git write-back (D-078).",
  'function off() { return Promise.reject(new Error("git push disabled")); }',
  "export const listRemoteTree = off;",
  "export const pushChanges = off;",
].join("\n");

const GIT_REMOTE_OFF = "\0facilis:git-remote-off";
const GIT_REMOTE_STUB = [
  "// Compiled out: this deployment provides no git proxy (D-079).",
  'function off() { return Promise.reject(new Error("git remote disabled")); }',
  "export function proxyBase() { return null; }",
  "export function probeProxy() { return Promise.resolve(false); }",
  "export const cloneRepo = off;",
  "export const fetchRepo = off;",
  "export const pullRepo = off;",
  "export const pushRepo = off;",
  "export const listRemotes = off;",
  "export const setRemote = off;",
  "export const remoteStatus = () => Promise.resolve({ ahead: 0, behind: 0 });",
].join("\n");

const GIT_REMOTE_SESSION_OFF = "\0facilis:git-remote-session-off";
const GIT_REMOTE_SESSION_STUB = [
  "// Compiled out with the proxy (D-079): the remote panel has no transport to drive.",
  "export class GitRemoteSession {",
  "  subscribe = () => () => {};",
  '  getSnapshot = () => ({ proxy: null, available: false, root: null, url: null, branch: null, ahead: 0, behind: 0, busy: false, phase: "", error: "Git remotes are disabled in this deployment." });',
  "  async detect() {}",
  "  async setRemote() { return false; }",
  "  async fetch() { return false; }",
  "  async pull() { return false; }",
  "  async push() { return false; }",
  "}",
].join("\n");

const GIT_PROVIDER_OFF = "\0facilis:git-provider-off";
const GIT_PROVIDER_STUB = [
  "// Compiled out with the import and the push: no host table, no URL parsing (D-063).",
  "export const GIT_PROVIDERS = [];",
  "export function detectGitProvider() { return null; }",
  "export function hostOfGitInput() { return null; }",
  "export function normalizeGitToken() { return null; }",
  "export function parseGitRepo() { return null; }",
].join("\n");

export interface LoadedDeployment {
  deployment: ResolvedDeployment;
  /** SHA-256 of the config bytes: the artifact names the policy that produced it. */
  configHash: string;
  source: string;
}

/**
 * Read the deployment synchronously, at config time. Fail-closed: a missing or invalid
 * file throws here, which fails the build instead of producing a permissive artifact.
 */
export function loadDeployment(): LoadedDeployment {
  const value = process.env[DEPLOYMENT_CONFIG_ENV];
  const deployment = deploymentFromEnv({
    value,
    readFile: (filePath) => fs.readFileSync(filePath, "utf8"),
  });
  const configHash = createHash("sha256")
    .update(value === undefined ? "open" : fs.readFileSync(value))
    .digest("hex");
  return { deployment, configHash, source: value ?? "built-in open profile" };
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

/**
 * CSP hashes for the inline scripts the built page carries. The pre-paint theme script has
 * no external file to load, and without its hash the policy would drop it silently (a theme
 * flash that looks like a rendering bug). A future inline script is covered for free.
 */
function inlineScriptHashes(indexHtml: string): string[] {
  const hashes: string[] = [];
  const pattern = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  for (const match of indexHtml.matchAll(pattern)) {
    if (match[1].trim() === "") continue;
    hashes.push(createHash("sha256").update(match[1]).digest("base64"));
  }
  return hashes;
}

/** Relative paths, sorted, '/'-separated: the environment manifest must be stable. */
function listFiles(dir: string, base = dir, found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, found);
    else if (entry.isFile()) found.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return found.sort();
}

/**
 * The L0 removal of the git implementation when the policy allows none: the import
 * (D-073) and the write-back (D-078) are separate switches, but the host table and
 * parser they share only disappear when neither direction can run.
 */
function gitNetworkStub(deployment: ResolvedDeployment): Plugin {
  const importOff = deployment.profile === "managed" && !deployment.projects.imports.git;
  const pushOff = deployment.profile === "managed" && !deployment.projects.exports.git;
  const providerOff = importOff && pushOff;
  // Real git needs the proxy hop (D-079); without one the whole remote half is stubbed.
  const remoteOff = deployment.profile === "managed" && deployment.projects.gitProxy === null;
  return {
    name: "facilis-git-network-off",
    // Pre: vite:resolve resolves "./git-import" before a normal plugin's hook sees
    // it, and the resolved id is what Rollup would then load. Winning the ordering is
    // what makes this a build-time removal rather than a runtime guard.
    enforce: "pre",
    resolveId(id) {
      if (importOff && (id === "./git-import" || /[\\/]src[\\/]vv[\\/]git-import\.ts$/.test(id))) {
        return GIT_IMPORT_OFF;
      }
      if (pushOff && (id === "./git-push" || /[\\/]src[\\/]vv[\\/]git-push\.ts$/.test(id))) {
        return GIT_PUSH_OFF;
      }
      // The alias form reaches this hook already rewritten to an extension-less path
      // (vite:resolve appends .ts later), so the absolute-path test must accept both.
      if (
        remoteOff &&
        (id === "./git-remote" ||
          id === "@/vv/git-remote" ||
          /[\\/]src[\\/]vv[\\/]git-remote(\.ts)?$/.test(id))
      ) {
        return GIT_REMOTE_OFF;
      }
      if (
        remoteOff &&
        (id === "./git-remote-session" ||
          id === "@/vv/git-remote-session" ||
          /[\\/]src[\\/]vv[\\/]git-remote-session(\.ts)?$/.test(id))
      ) {
        return GIT_REMOTE_SESSION_OFF;
      }
      // The host table and parser carry the only URLs either direction would call.
      if (
        providerOff &&
        (id === "./git-provider" ||
          id === "@/vv/git-provider" ||
          /[\\/]src[\\/]vv[\\/]git-provider\.ts$/.test(id))
      ) {
        return GIT_PROVIDER_OFF;
      }
      return null;
    },
    load(id) {
      if (id === GIT_IMPORT_OFF) return GIT_IMPORT_STUB;
      if (id === GIT_PUSH_OFF) return GIT_PUSH_STUB;
      if (id === GIT_REMOTE_OFF) return GIT_REMOTE_STUB;
      if (id === GIT_REMOTE_SESSION_OFF) return GIT_REMOTE_SESSION_STUB;
      if (id === GIT_PROVIDER_OFF) return GIT_PROVIDER_STUB;
      return null;
    },
  };
}

/**
 * Compile the profile into the bundle and, on a build, write the artifacts an operator
 * deploys: headers.conf, mirror-allowlist.json, npmrc.template and environment.json.
 */
export function deploymentPlugin(): Plugin[] {
  const loaded = loadDeployment();
  const version = process.env[ENV_VERSION] ?? "0.0.0";
  // D-198: the minimum table is the committed packages/*/package.json versions, read at
  // config time so dev, build and Vitest all compile the same literal.
  const minimums = readPackageMinimums(fileURLToPath(new URL("../packages", import.meta.url)));
  let resolved: ResolvedConfig | null = null;

  return [
    gitNetworkStub(loaded.deployment),
    // Dev-only: the deployed build gets the proxy from the Pages Function (D-079), so
    // this middleware exists only to give `pnpm ide:dev` the same /git-proxy route.
    gitProxyDevPlugin(),
    // Dev-only egress bridge (D-229): a managed build with the gate disabled does not mount
    // it (the SPA fallback answers); the open profile always mounts it and answers 404.
    ...(loaded.deployment.profile === "managed" && !loaded.deployment.network.egress.enabled
      ? []
      : [egressProxyDevPlugin(loaded.deployment.network.egress)]),
    {
      name: "facilis-deployment",
      config(_config, env) {
        // A literal in the bundle: there is no file to fetch and nothing to override.
        const define: Record<string, string> = {
          __FACILIS_DEPLOYMENT__: JSON.stringify(loaded.deployment),
          __FACILIS_ENV_VERSION__: JSON.stringify(version),
          // The released @facilis.dev/* versions, one per package (D-166/D-198): new
          // projects pin each dep to its own version, and the boot gate enforces them.
          __FACILIS_MINIMUM_PACKAGES__: JSON.stringify(minimums),
          // Dev-only local workspace packages (issue #41, D-196): true only for a real dev
          // server, never a production build, and never under Vitest (which also runs in
          // serve mode) so unit tests stay in the release/npm mode by default.
          // FACILIS_IDE_LOCAL_PACKAGES=0 opts back into npm to test a pinned release.
          __FACILIS_LOCAL_PACKAGES__: JSON.stringify(
            env.command === "serve" &&
              process.env.VITEST !== "true" &&
              process.env.FACILIS_IDE_LOCAL_PACKAGES !== "0",
          ),
        };
        // The controller reads this at boot (ide/src/vv/controller.ts); a managed build
        // sets it from its policy unless the operator chose one explicitly.
        const previewOrigin = loaded.deployment.projects.preview.origin;
        if (previewOrigin !== null && process.env.VITE_PREVIEW_ORIGIN === undefined) {
          define["import.meta.env.VITE_PREVIEW_ORIGIN"] = JSON.stringify(previewOrigin);
        }
        if (previewOrigin !== null && process.env.VITE_PREVIEW_POPOUT === undefined) {
          define["import.meta.env.VITE_PREVIEW_POPOUT"] = JSON.stringify("isolated");
        }
        return { define };
      },
      configResolved(config) {
        resolved = config;
      },
      transformIndexHtml: {
        // Runs after vv-precache-and-hints (registered earlier), which adds the registry
        // dns-prefetch hint this rewrites for a managed build.
        order: "post",
        handler: (html) => rewriteRegistryHint(html, loaded.deployment),
      },
      closeBundle() {
        if (resolved === null) return;
        const outDir = path.resolve(resolved.root, resolved.build.outDir);
        // index.html is already written at closeBundle: read it for the inline hashes.
        const indexPath = path.join(outDir, "index.html");
        const inlineScripts = fs.existsSync(indexPath)
          ? inlineScriptHashes(fs.readFileSync(indexPath, "utf8"))
          : [];
        const input: ArtifactInput = {
          deployment: loaded.deployment,
          providerHosts: PROVIDER_BASE_URLS,
          version,
          configHash: loaded.configHash,
          inlineScripts,
        };

        const files: Record<string, string> = {
          "headers.conf": renderHeaders(input),
          "mirror-allowlist.json": renderMirrorAllowlist(loaded.deployment),
          "npmrc.template": renderProjectNpmrc(loaded.deployment),
        };
        for (const [name, text] of Object.entries(files)) {
          fs.writeFileSync(path.join(outDir, name), text);
        }

        // The manifest names every emitted artifact and is written last, so a half-written
        // output directory never carries a complete-looking manifest.
        const skipped = new Set([...Object.keys(files), "environment.json"]);
        const artifacts: Record<string, string> = {};
        for (const file of listFiles(outDir)) {
          if (!skipped.has(file)) artifacts[file] = sha256File(path.join(outDir, file));
        }
        fs.writeFileSync(
          path.join(outDir, "environment.json"),
          renderEnvironment({ ...input, artifacts }),
        );
      },
    },
  ];
}
