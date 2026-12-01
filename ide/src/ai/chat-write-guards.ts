// The refusals every write path shares before the analyzer runs (D-181, #262): a path outside
// the project and content over the per-call cap are findings, not analysis work. Split out of
// chat-writes.ts so the surgical edit and the validator dry run refuse exactly like write_file.

import { finding, findingsOutcome, type WriteFindings } from "./chat-write-types";
import { isSafeProjectPath } from "./ptc/policy";

/** One tool call cannot stream an unbounded file into the validator. */
export const MAX_WRITE_CHARS = 200_000;

/** The finding a write would return, or null when the write may be analyzed. */
export function guardWrite(path: string, content: string | undefined): WriteFindings | null {
  if (!isSafeProjectPath(path)) {
    return findingsOutcome(path, [
      finding(
        "file-path-allowed",
        path,
        "Write paths must be relative to the project root: " + JSON.stringify(path),
        "Use a project-relative path with no leading slash and no '..' or '.' segment.",
      ),
    ]);
  }
  if (content !== undefined && content.length > MAX_WRITE_CHARS) {
    return findingsOutcome(path, [
      finding(
        "file-content-cap",
        path,
        "The content is " +
          content.length +
          " characters; one write carries at most " +
          MAX_WRITE_CHARS +
          ".",
        "Write the file in smaller pieces or keep each write under the cap.",
      ),
    ]);
  }
  return null;
}
