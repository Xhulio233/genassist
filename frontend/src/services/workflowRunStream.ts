/**
 * Reading a streamed workflow test run (POST genagent/workflow/test with
 * Accept: text/event-stream). The server sends a `node` frame each time a node
 * of the tested graph starts, ends or pauses for input, then `done` with the
 * test result or `error` with its error envelope.
 */

/** Where one node of the tested graph is in the run. */
export type NodeRunStatus = "running" | "completed" | "failed" | "waiting";

export interface NodeRunEvent {
  id: string;
  status: NodeRunStatus;
  /** Set on the end frames. */
  duration_ms?: number;
}

export interface StreamFrame {
  event: string;
  data: unknown;
}

const NODE_RUN_STATUSES = new Set<string>(["running", "completed", "failed", "waiting"]);

export const isNodeRunEvent = (data: unknown): data is NodeRunEvent => {
  if (typeof data !== "object" || data === null) return false;
  const { id, status } = data as Record<string, unknown>;
  return typeof id === "string" && typeof status === "string" && NODE_RUN_STATUSES.has(status);
};

/** One frame's text (without its blank-line end); null for a comment (keep-alive) or bad JSON. */
const parseFrame = (block: string): StreamFrame | null => {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (!data.length) return null;
  try {
    return { event, data: JSON.parse(data.join("\n")) };
  } catch {
    return null;
  }
};

/**
 * Reads the frames of a response whose text arrives a piece at a time. Give
 * `read` the WHOLE text received so far (as XMLHttpRequest.responseText grows);
 * it returns only the frames completed since the last call.
 */
export class StreamFrameReader {
  private consumed = 0;

  read(text: string): StreamFrame[] {
    const frames: StreamFrame[] = [];
    // Frames end with a blank line; one still arriving waits for the next read.
    const pending = text.slice(this.consumed).replace(/\r\n/g, "\n");
    const lastEnd = pending.lastIndexOf("\n\n");
    if (lastEnd < 0) return frames;
    for (const block of pending.slice(0, lastEnd).split("\n\n")) {
      const frame = parseFrame(block);
      if (frame) frames.push(frame);
    }
    this.consumed += this.consumedLength(text.slice(this.consumed), lastEnd + 2);
    return frames;
  }

  /** How many characters of `raw` make up the first `normalized` characters once CRLFs are LFs. */
  private consumedLength(raw: string, normalized: number): number {
    if (!raw.includes("\r")) return normalized;
    let seen = 0;
    let index = 0;
    while (seen < normalized && index < raw.length) {
      index += raw.startsWith("\r\n", index) ? 2 : 1;
      seen += 1;
    }
    return index;
  }
}
