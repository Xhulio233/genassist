import { describe, it, expect } from "vitest";
import { isNodeRunEvent, StreamFrameReader } from "@/services/workflowRunStream";

describe("StreamFrameReader", () => {
  it("returns only the frames completed since the last read of the growing text", () => {
    const reader = new StreamFrameReader();
    let text = 'event: node\ndata: {"id": "a", "status": "running"}\n\n';
    expect(reader.read(text)).toEqual([{ event: "node", data: { id: "a", status: "running" } }]);

    text += 'event: node\ndata: {"id": "a", "status": "comp';
    expect(reader.read(text)).toEqual([]);

    text += 'leted"}\n\nevent: done\ndata: {"result": {"status": "completed"}}\n\n';
    expect(reader.read(text)).toEqual([
      { event: "node", data: { id: "a", status: "completed" } },
      { event: "done", data: { result: { status: "completed" } } },
    ]);
    expect(reader.read(text)).toEqual([]);
  });

  it("skips keep-alive comments and frames whose data is not JSON", () => {
    const reader = new StreamFrameReader();
    expect(reader.read(': ping\n\nevent: node\ndata: {oops\n\ndata: {"x": 1}\n\n')).toEqual([
      { event: "message", data: { x: 1 } },
    ]);
  });

  it("reads CRLF line endings and keeps its place in the raw text", () => {
    const reader = new StreamFrameReader();
    const first = 'event: node\r\ndata: {"id": "a", "status": "running"}\r\n\r\n';
    expect(reader.read(first)).toHaveLength(1);
    const both = `${first}event: node\r\ndata: {"id": "b", "status": "running"}\r\n\r\n`;
    expect(reader.read(both)).toEqual([{ event: "node", data: { id: "b", status: "running" } }]);
  });
});

describe("isNodeRunEvent", () => {
  it("accepts the four node statuses only", () => {
    expect(isNodeRunEvent({ id: "a", status: "waiting" })).toBe(true);
    expect(isNodeRunEvent({ id: "a", status: "skipped" })).toBe(false);
    expect(isNodeRunEvent({ status: "running" })).toBe(false);
    expect(isNodeRunEvent(null)).toBe(false);
  });
});
