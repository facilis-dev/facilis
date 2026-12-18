// The per-turn prompt context (D-045/D-048): the project as the model should see it.
//
// Kept beside ChatSession rather than inside it because the session file is close
// to the 300-line limit and this is a self-contained read: files, the open buffer,
// facilis.config.ts and the user's AGENTS.md (SPEC §9.1 Model A). Project facts reach
// the model through the analyzer tools, not a live manifest projection.

import { aiWritePolicy } from "@/deploy/current";
import { DESIGN_PATH } from "./design";
import { INSTRUCTIONS_PATH } from "./instructions";
import type { PtcToolSpec } from "./ptc/protocol";
import { buildSystemPrompt } from "./prompt";
import { PROJECT_DOC_PATHS } from "./prompt-docs";
import type { ChatContextInfo } from "./types";

export interface ContextHost {
  /** Project-relative paths. */
  files(): readonly string[];
  read(path: string): Promise<string>;
  activeFile(): Promise<{ path: string; content: string } | null>;
}

export interface ChatContext {
  system: string;
  context: ChatContextInfo;
}

export interface ChatContextOptions {
  /** PTC tool specs; empty only in tests (the chat always has the runtime, D-103). */
  tools?: readonly PtcToolSpec[];
}

export async function buildChatContext(
  host: ContextHost,
  options: ChatContextOptions = {},
): Promise<ChatContext> {
  const files = host.files();
  const activeFile = await host.activeFile();
  const config = await host.read("facilis.config.ts");
  // An editor tab with unsaved AGENTS.md edits is what the user means right now.
  const instructions =
    activeFile?.path === INSTRUCTIONS_PATH
      ? activeFile.content
      : await host.read(INSTRUCTIONS_PATH);
  // Same rule as AGENTS.md: an open tab with unsaved edits is the current intent.
  const design =
    activeFile?.path === DESIGN_PATH ? activeFile.content : await host.read(DESIGN_PATH);
  // The docs set is what an earlier turn decided; a static template has none, so an empty
  // read is the normal case, not an error (#259).
  const projectDocs = (
    await Promise.all(
      PROJECT_DOC_PATHS.map(async (path) => ({ path, content: await host.read(path) })),
    )
  ).filter((doc) => doc.content.length > 0);
  return {
    system: buildSystemPrompt({
      files,
      activeFile,
      configFile: config.length > 0 ? { path: "facilis.config.ts", content: config } : null,
      instructions:
        instructions.length > 0 ? { path: INSTRUCTIONS_PATH, content: instructions } : null,
      designFile: design.length > 0 ? { path: DESIGN_PATH, content: design } : null,
      projectDocs,
      tools: options.tools ?? [],
      writePolicy: aiWritePolicy,
    }),
    context: {
      files: files.length,
      activeFile: activeFile?.path ?? null,
      instructions: instructions.length > 0,
    },
  };
}
