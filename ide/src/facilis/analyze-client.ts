// Browser-side project analysis for the IDE (task-6, task-10).
//
// Reads the active project's DSL surface out of the VFS, hands it to one module worker that
// runs @facilis.dev/analyze with oxc-parser's wasm binding, and returns the fact model. The
// contract is throw-free (project-analysis.ts): every failure is an { ok:false, error } the
// panel renders, so nothing here can take React down.
//
// Two callers share the same snapshot read: the project-graph panel analyzes the project as
// it is, the AI patch validator analyzes it before and after a proposed patch set. The read
// is cached per controller snapshot (the file-list array reference), so a chat write does
// not re-read hundreds of files the graph panel just read.
//
// One worker per tab is intentional: the wasm instance reserves ~250 MiB of linear memory,
// and analyses are serialized so a late result can never land on a newer snapshot.

import type { IdeController } from "@/vv/controller";
import { analysisSizeError, selectAnalysisFiles, unanalyzedFolders } from "./analyze-files";
import {
  isErrorMessage,
  isReadyMessage,
  isResultMessage,
  toAnalyzeRequest,
  type AnalyzeRequest,
} from "./analyze-protocol";
import { frameworkProjectFiles } from "./framework-sources";
import type { ProjectAnalysisResult, ProjectSourceResult } from "./project-analysis";

/** The wasm module is ~1.5 MB; a cold load on a slow link is the slowest healthy path. */
const READY_TIMEOUT_MS = 30_000;
/** The probe parsed 813 files in ~330 ms; this only catches a hung worker. */
const ANALYSIS_TIMEOUT_MS = 30_000;

let worker: Worker | null = null;
let ready: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function absolutePath(root: string, relative: string): string {
  return root === "/" ? "/" + relative : root + "/" + relative;
}

/** Spawn the worker and resolve once it reports its wasm module is evaluable. */
function spawnWorker(): Promise<Worker> {
  const instance = new Worker(new URL("./analyze-worker.ts", import.meta.url), {
    type: "module",
    name: "facilis-analyze",
  });
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      instance.removeEventListener("message", onMessage);
      instance.removeEventListener("error", onError);
    };
    const onMessage = (event: MessageEvent<unknown>): void => {
      if (!isReadyMessage(event.data)) return;
      cleanup();
      resolve(instance);
    };
    const onError = (event: ErrorEvent): void => {
      cleanup();
      instance.terminate();
      reject(new Error(event.message.length > 0 ? event.message : "analyzer worker failed"));
    };
    instance.addEventListener("message", onMessage);
    instance.addEventListener("error", onError);
    timer = setTimeout(() => {
      cleanup();
      instance.terminate();
      reject(new Error("analyzer worker did not become ready within 30s"));
    }, READY_TIMEOUT_MS);
  });
}

async function ensureWorker(): Promise<Worker> {
  if (worker !== null) return worker;
  if (ready === null) {
    ready = spawnWorker().then(
      (instance) => {
        worker = instance;
        return instance;
      },
      (error: unknown) => {
        ready = null;
        throw error;
      },
    );
  }
  return ready;
}

function terminateWorker(): void {
  worker?.terminate();
  worker = null;
  ready = null;
}

/** Send one request and wait for its result/error message, or the timeout. */
function requestAnalysis(
  target: Worker,
  files: ReadonlyMap<string, string>,
): Promise<ProjectAnalysisResult> {
  const request: AnalyzeRequest = toAnalyzeRequest(files);
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      target.removeEventListener("message", onMessage);
      target.removeEventListener("error", onError);
    };
    const onMessage = (event: MessageEvent<unknown>): void => {
      const message = event.data;
      if (isResultMessage(message)) {
        cleanup();
        // No VFS root here: the caller that rooted the read attaches the hints.
        resolve({ ok: true, analysis: message.analysis, layoutHints: [] });
        return;
      }
      if (isErrorMessage(message)) {
        cleanup();
        reject(new Error(message.message));
      }
    };
    const onError = (event: ErrorEvent): void => {
      cleanup();
      reject(new Error(event.message.length > 0 ? event.message : "analyzer worker failed"));
    };
    target.addEventListener("message", onMessage);
    target.addEventListener("error", onError);
    target.postMessage(request);
    timer = setTimeout(() => {
      cleanup();
      reject(new Error("analysis timed out after 30s"));
    }, ANALYSIS_TIMEOUT_MS);
  });
}

interface SourceCacheEntry {
  /** The controller snapshot's file list: a new array means a changed project. */
  readonly snapshotFiles: readonly string[];
  readonly root: string;
  readonly result: Promise<ProjectSourceResult>;
}

let sourceCache: SourceCacheEntry | null = null;

/**
 * Drop the cached source read so the next analysis re-reads the VFS. A studio write (the
 * prerender toggle, issue #84) lands before the debounced re-index publishes a new files
 * array, and the cache keys on that array's identity — without this the refresh would
 * re-analyze the stale bytes.
 */
export function invalidateProjectSources(): void {
  sourceCache = null;
}

function activeRoot(controller: IdeController): string | null {
  const snapshot = controller.getSnapshot();
  return (
    snapshot.workspaceFolders.find((folder) => folder.id === snapshot.activeFolderId)?.rootPath ??
    null
  );
}

/** In-flight VFS reads. One read is a kernel round-trip; sequential made a 160-file
 * load take longer than the 30 s program budget in the browser VM. */
const READ_CONCURRENCY = 8;

/** Read the selected files in chunks, preserving selection order. */
async function readSources(
  paths: readonly string[],
  read: (path: string) => Promise<string>,
): Promise<string[]> {
  const sources: string[] = [];
  const readChunk = async (start: number): Promise<void> => {
    const end = Math.min(start + READ_CONCURRENCY, paths.length);
    const values = await Promise.all(paths.slice(start, end).map((path) => read(path)));
    values.forEach((value, offset) => {
      sources[start + offset] = value;
    });
    if (end < paths.length) await readChunk(end);
  };
  await readChunk(0);
  return sources;
}

async function readSelectedSources(
  controller: IdeController,
  snapshotFiles: readonly string[],
  root: string,
): Promise<ProjectSourceResult> {
  const selection = selectAnalysisFiles(snapshotFiles, root);
  if (!selection.ok) return selection;
  const sources = await readSources(selection.paths, (path) =>
    controller.readFileText(absolutePath(root, path)),
  );
  const files = new Map<string, string>();
  let totalChars = 0;
  for (const [index, path] of selection.paths.entries()) {
    const source = sources[index] ?? "";
    totalChars += source.length;
    const sizeError = analysisSizeError(totalChars);
    if (sizeError !== null) return { ok: false, error: sizeError };
    files.set(path, source);
  }
  return { ok: true, files, hints: unanalyzedFolders(snapshotFiles, root) };
}

/**
 * The analyzer's file map for the active project, cached per controller snapshot. Shared by
 * the graph panel and the patch validator; a snapshot change (files array identity) drops it.
 */
export function loadProjectSources(controller: IdeController): Promise<ProjectSourceResult> {
  const snapshot = controller.getSnapshot();
  const root = activeRoot(controller);
  if (root === null) return Promise.resolve({ ok: false, error: "no active project to analyze" });
  const cached = sourceCache;
  if (cached !== null && cached.snapshotFiles === snapshot.files && cached.root === root) {
    return cached.result;
  }
  const entry: SourceCacheEntry = {
    snapshotFiles: snapshot.files,
    root,
    result: readSelectedSources(controller, snapshot.files, root),
  };
  sourceCache = entry;
  // A read can fail transiently (bridge restart). Do not pin the failure; the next ask
  // retries against the same snapshot. Deterministic failures (size caps) stay cached.
  entry.result.catch(() => {
    if (sourceCache === entry) sourceCache = null;
  });
  return entry.result;
}

/** Analyze one file map on the shared worker. Requests are serialized one at a time. */
export function analyzeProjectFiles(
  files: ReadonlyMap<string, string>,
): Promise<ProjectAnalysisResult> {
  // The VFS snapshot never lists node_modules, so the installed framework source (which
  // db/schema.ts re-exports its tables from) is merged in here, at the one choke point
  // every caller — graph, patch validator, release preview — goes through. Project files
  // win on collision (there is none today); the framework set is fixed and read from the
  // bundle, so it does not count against the VFS size caps applied above.
  const merged = new Map(frameworkProjectFiles());
  for (const [path, source] of files) merged.set(path, source);
  const run = queue.then(() => analyzeFiles(merged));
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function analyzeFiles(files: ReadonlyMap<string, string>): Promise<ProjectAnalysisResult> {
  try {
    const target = await ensureWorker();
    return await requestAnalysis(target, files);
  } catch (error) {
    terminateWorker();
    return { ok: false, error: messageOf(error) };
  }
}

/** Analyze the active project from its cached VFS snapshot. */
export async function loadProjectAnalysis(
  controller: IdeController,
): Promise<ProjectAnalysisResult> {
  try {
    const sources = await loadProjectSources(controller);
    if (!sources.ok) return sources;
    const result = await analyzeProjectFiles(sources.files);
    // The selection, not the analyzer, is what can hide a moved tree (#346): a withheld file
    // never reached the analyzer, so only this path can explain it.
    return result.ok ? { ...result, layoutHints: sources.hints } : result;
  } catch (error) {
    return { ok: false, error: messageOf(error) };
  }
}
