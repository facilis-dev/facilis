// The dev-server log section of the system prompt (#258, D-236).
//
// Its own module: prompt.ts sits at the file-length limit, and the order this teaches is a
// runtime contract — read the server's own words before spending the user's time on Run.

/** One line in the tool list itself (#287): the model looked for the log as a file first. */
export const DEV_LOG_TOOL_HINT =
  "- dev_logs reads the dev server's output; the `.facilis/` tree is not readable as files.";

/** The hint belongs to the advertised tools, so it appears only when dev_logs is registered. */
export function devLogHints(registered: boolean): readonly string[] {
  return registered ? [DEV_LOG_TOOL_HINT] : [];
}

export const DEV_LOG_PROMPT = [
  "## The dev server's own output (dev_logs)",
  "dev_logs reads the tail of the output the IDE's run terminal already shows: install errors, Vite compile errors, Nitro plugin errors, failed HMR reloads and a boot that died before the preview appeared. Its result is { running, lines, truncated }; it is read-only, so you cannot restart or kill a server with it (the user's Run control does that).",
  "- Call it when preview_state is not running, when a start failed, or when the app runs but a build or HMR error is plausible: the cause is usually in the server's own words.",
  "- Read the tail before asking the user to Run or restart: fix what the log names when the fix is mechanical, and hand the cause back only when it is outside the project (a missing credential, a broken environment).",
  "- lines caps the tail (default 120, at most 200) and truncated means older output was dropped, so the first line is not necessarily where the failure begins.",
].join("\n");
