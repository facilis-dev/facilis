// The tail of a terminal tab's output (#258, D-236): the dev server's own words for the
// assistant, taken from the same bytes the xterm renders instead of a second pipe.
//
// The ring is bounded twice: a line count keeps the tail useful after a long install, and a
// character count keeps one pathological line (a minified bundle dump) from filling memory.
// It holds plain text, because the model reads words, not terminal control sequences.

/** The ring keeps more than the tool's 200-line / 32 KB window, so the window is not the ring. */
const KEEP_LINES = 400;
const KEEP_CHARS = 64_000;

export interface TerminalTail {
  lines: string[];
  /** Older output was dropped: either the ring evicted it or the window cut it. */
  truncated: boolean;
}

export class TerminalLog {
  private lines: string[] = [];
  /** The line being written: a chunk can end mid-line, so the rest arrives with the next one. */
  private pending = "";
  private chars = 0;
  private dropped = false;

  /** Append one output chunk, as the terminal receives it. */
  append(chunk: string): void {
    // Normalise a Windows line end first: it is one break, not a cursor rewind.
    const parts = (this.pending + chunk).replace(/\r\n/g, "\n").split("\n");
    this.pending = parts.pop() ?? "";
    for (const line of parts) this.push(line);
    if (this.pending.length > KEEP_CHARS) {
      this.pending = this.pending.slice(-KEEP_CHARS);
      this.dropped = true;
    }
  }

  /** The newest `maxLines` lines within `maxChars`, newest last. */
  tail(maxLines: number, maxChars: number): TerminalTail {
    const all = this.readable();
    let from = Math.max(0, all.length - Math.max(1, maxLines));
    let chars = 0;
    for (let index = all.length - 1; index >= from; index -= 1) {
      const width = all[index].length + 1;
      if (chars + width > maxChars) {
        if (index === all.length - 1) {
          // One line wider than the whole window: keep its end, where the message is.
          return { lines: [all[index].slice(-maxChars)], truncated: true };
        }
        from = index + 1;
        break;
      }
      chars += width;
    }
    return { lines: all.slice(from), truncated: this.dropped || from > 0 };
  }

  private push(raw: string): void {
    const line = clean(raw);
    this.lines.push(line);
    this.chars += line.length + 1;
    while (this.lines.length > KEEP_LINES || this.chars > KEEP_CHARS) {
      const gone = this.lines.shift();
      if (gone === undefined) break;
      this.chars -= gone.length + 1;
      this.dropped = true;
    }
  }

  private readable(): string[] {
    const all = this.pending.length === 0 ? [...this.lines] : [...this.lines, clean(this.pending)];
    while (all.length > 0 && all[all.length - 1] === "") all.pop();
    return all;
  }
}

/**
 * A carriage return rewinds the cursor, so a progress line ("10%\r50%\r100%") reads as its
 * final state — what the terminal shows, and what the error that follows it is about.
 */
function clean(raw: string): string {
  const at = raw.lastIndexOf("\r");
  return stripAnsi(at === -1 ? raw : raw.slice(at + 1));
}

// CSI (colours, cursor movement, erase), OSC (titles, hyperlinks) and single-character escapes.
// oxlint-disable-next-line no-control-regex
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][\s\S]*?(?:\u0007|\u001b\\)|[@-Z\\-_])/g;
// oxlint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

function stripAnsi(text: string): string {
  return text.replace(ANSI, "").replace(CONTROLS, "");
}
