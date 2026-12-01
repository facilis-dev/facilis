// Exact find/replace for the AI's surgical edit tool (issue #262).
//
// The contract is exact-once: a fragment that matches twice is ambiguous and the model has to
// disambiguate it with more surrounding context, because a first-match or a fuzzy replacement
// silently corrupts code the model never read. The helpers are pure so the refusal wording and
// the candidate lines are unit-tested without the write engine.

/** One line the not-found error points at. */
export interface CandidateLine {
  /** 1-based line number in the file as the turn sees it. */
  line: number;
  /** The line, trimmed and capped for the tool result. */
  text: string;
}

const CANDIDATE_LIMIT = 3;
const CANDIDATE_CHARS = 160;
/** Shorter fragments ("id", "if") match too many unrelated lines to be a useful hint. */
const MIN_TOKEN_CHARS = 3;

/** Non-overlapping occurrences of `find`; an empty fragment never matches. */
export function countOccurrences(content: string, find: string): number {
  if (find.length === 0) return 0;
  let count = 0;
  let at = content.indexOf(find);
  while (at !== -1) {
    count += 1;
    at = content.indexOf(find, at + find.length);
  }
  return count;
}

/** Every occurrence, for `all: true`; only call with a non-empty match. */
export function replaceAll(content: string, find: string, replace: string): string {
  return content.split(find).join(replace);
}

/** The single occurrence; the caller has already established there is exactly one. */
export function replaceOnce(content: string, find: string, replace: string): string {
  const at = content.indexOf(find);
  if (at === -1) return content;
  return content.slice(0, at) + replace + content.slice(at + find.length);
}

/** The lines an editor would show: a trailing newline does not open an empty last line. */
export function lineCount(content: string): number {
  if (content.length === 0) return 0;
  const breaks = content.split("\n").length;
  return content.endsWith("\n") ? breaks - 1 : breaks;
}

/** Identifiers of the fragment's first non-empty line: the anchor the hint matches on. */
function tokensOf(anchor: string): readonly string[] {
  const words = anchor.match(/[A-Za-z_$][\w$]*/g) ?? [];
  const distinct = [...new Set(words.filter((word) => word.length >= MIN_TOKEN_CHARS))];
  return distinct.length > 0 ? distinct : [anchor];
}

/**
 * The lines that most resemble `find`, so a not-found error points at the anchor the model
 * meant instead of only saying "no match". Scored by shared identifiers with the fragment's
 * first non-empty line; longer identifiers weigh more, ties keep the earlier line.
 */
export function candidateLines(
  content: string,
  find: string,
  limit: number = CANDIDATE_LIMIT,
): readonly CandidateLine[] {
  const anchor =
    find
      .split("\n")
      .find((line) => line.trim().length > 0)
      ?.trim() ?? "";
  if (anchor.length === 0) return [];
  const tokens = tokensOf(anchor);
  const scored: { line: number; text: string; score: number }[] = [];
  for (const [index, raw] of content.split("\n").entries()) {
    const text = raw.trim();
    if (text.length === 0) continue;
    let score = 0;
    for (const token of tokens) if (text.includes(token)) score += token.length;
    if (score > 0) scored.push({ line: index + 1, text: text.slice(0, CANDIDATE_CHARS), score });
  }
  return scored
    .sort((left, right) => right.score - left.score || left.line - right.line)
    .slice(0, limit)
    .map(({ line, text }) => ({ line, text }));
}
