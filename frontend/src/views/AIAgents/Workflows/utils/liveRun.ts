import type { NodeRunEvent, NodeRunStatus } from "@/services/workflowRunStream";

/** One node of a test run in progress, as the streamed run has reported it so far. */
export interface LiveNodeRun {
  status: NodeRunStatus;
  /**
   * When the node last started, as a place in the run's sequence of events (not a clock time:
   * several frames can arrive in one read, in the same millisecond, but their order holds).
   */
  startedAt: number;
  durationMs?: number;
  /** How many times it has started (more than once inside a loop). */
  runs: number;
}

export type LiveRun = Record<string, LiveNodeRun>;

/** The run with its `seq`-th streamed node event applied. Never mutates `run`. */
export const applyNodeRun = (run: LiveRun, event: NodeRunEvent, seq: number): LiveRun => {
  const known = run[event.id];
  if (event.status === "running") {
    return { ...run, [event.id]: { status: "running", startedAt: seq, runs: (known?.runs ?? 0) + 1 } };
  }
  return {
    ...run,
    [event.id]: {
      startedAt: known?.startedAt ?? seq,
      runs: known?.runs ?? 1,
      status: event.status,
      ...(event.duration_ms !== undefined ? { durationMs: event.duration_ms } : {}),
    },
  };
};

// "waiting" is a node paused for a person's input: still in progress, not ended.
const RAW_STATUS: Record<NodeRunStatus, string> = {
  running: "running",
  waiting: "running",
  completed: "success",
  failed: "failed",
};

/**
 * The live run in the shape of a test response's node execution map, so the Execution view's
 * model (buildExecutionViewModel) reads it like a finished run.
 */
export const liveRunAsResponse = (run: LiveRun) => ({
  nodeExecutionStatus: Object.fromEntries(
    Object.entries(run).map(([nodeId, node]) => [
      nodeId,
      {
        status: RAW_STATUS[node.status],
        startTime: node.startedAt,
        ...(node.durationMs !== undefined ? { time_taken: node.durationMs } : {}),
        ...(node.runs > 1 ? { run: node.runs } : {}),
      },
    ])
  ),
});

export interface LiveRunCounts {
  running: number;
  completed: number;
  failed: number;
}

export const countLiveRun = (run: LiveRun): LiveRunCounts => {
  const counts: LiveRunCounts = { running: 0, completed: 0, failed: 0 };
  for (const node of Object.values(run)) {
    if (node.status === "running" || node.status === "waiting") counts.running += 1;
    else if (node.status === "completed") counts.completed += 1;
    else counts.failed += 1;
  }
  return counts;
};

export type LiveEdgeState = "flowing" | "taken" | "idle";

const inProgress = (node: LiveNodeRun) => node.status === "running" || node.status === "waiting";

/**
 * How an edge looks in the live view: `flowing` while data moves along it (into a running node
 * from one that ran; for a tool wired into an agent, while the agent's call to it runs), and
 * `taken` once both of its ends have run.
 */
export const liveEdgeState = (
  run: LiveRun,
  edge: { source: string; target: string; targetHandle?: string | null }
): LiveEdgeState => {
  const from = run[edge.source];
  const to = run[edge.target];
  if (!from || !to) return "idle";
  const isToolEdge = (edge.targetHandle ?? "").includes("tools");
  const flowing = isToolEdge ? inProgress(from) && inProgress(to) : inProgress(to);
  return flowing ? "flowing" : "taken";
};
