import { describe, it, expect } from "vitest";
import {
  applyNodeRun,
  countLiveRun,
  liveEdgeState,
  LiveRun,
  liveRunAsResponse,
} from "@/views/AIAgents/Workflows/utils/liveRun";
import { buildExecutionViewModel } from "@/views/AIAgents/Workflows/utils/executionView";

const run = (...events: [string, "running" | "completed" | "failed" | "waiting", number?][]): LiveRun =>
  events.reduce<LiveRun>(
    (current, [id, status, duration_ms], index) => applyNodeRun(current, { id, status, duration_ms }, 1000 + index),
    {}
  );

describe("applyNodeRun", () => {
  it("tracks each node from running to its end, counting re-runs", () => {
    const live = run(["a", "running"], ["a", "completed", 12], ["a", "running"]);
    expect(live.a).toEqual({ status: "running", startedAt: 1002, runs: 2 });
  });

  it("does not change the run it is given", () => {
    const before = run(["a", "running"]);
    applyNodeRun(before, { id: "a", status: "completed" }, 5);
    expect(before.a.status).toBe("running");
  });
});

describe("liveRunAsResponse", () => {
  it("orders nodes by when they started even when their events share a millisecond", () => {
    // Event order, not ids: "start" sorts after "agent" by id.
    const live = run(["start", "running"], ["start", "completed"], ["agent", "running"]);
    const model = buildExecutionViewModel(liveRunAsResponse(live));
    expect(model.byId.start.order).toBe(0);
    expect(model.byId.agent.order).toBe(1);
  });


  it("reads as a finished run's node map in the Execution view model", () => {
    const live = run(["in", "running"], ["in", "completed", 4], ["agent", "running"], ["form", "running"], ["form", "waiting"]);
    const model = buildExecutionViewModel(liveRunAsResponse(live));

    expect(Object.fromEntries(model.nodes.map((n) => [n.nodeId, [n.status, n.order]]))).toEqual({
      in: ["completed", 0],
      agent: ["running", 1],
      // Paused for a person's input: still in progress.
      form: ["running", 2],
    });
    expect(model.byId.in.durationMs).toBe(4);
  });
});

describe("countLiveRun", () => {
  it("counts waiting nodes as running", () => {
    expect(countLiveRun(run(["a", "running"], ["a", "completed"], ["b", "running"], ["c", "running"], ["c", "failed"], ["d", "running"], ["d", "waiting"]))).toEqual({
      running: 2,
      completed: 1,
      failed: 1,
    });
  });
});

describe("liveEdgeState", () => {
  const live = run(["in", "running"], ["in", "completed"], ["agent", "running"], ["tool", "running"], ["tool", "completed"]);

  it("flows into a running node from one that ran, and is idle where the run has not reached", () => {
    expect(liveEdgeState(live, { source: "in", target: "agent" })).toBe("flowing");
    expect(liveEdgeState(live, { source: "agent", target: "out" })).toBe("idle");
  });

  it("flows along a tool edge only while the agent's call to the tool runs", () => {
    const toolEdge = { source: "tool", target: "agent", targetHandle: "input_tools" };
    expect(liveEdgeState(live, toolEdge)).toBe("taken");
    expect(liveEdgeState(applyNodeRun(live, { id: "tool", status: "running" }, 9), toolEdge)).toBe("flowing");
  });

  it("is taken once both ends have run", () => {
    const done = applyNodeRun(live, { id: "agent", status: "completed" }, 9);
    expect(liveEdgeState(done, { source: "in", target: "agent" })).toBe("taken");
  });
});
