import { useCallback, useEffect, useRef, useState } from "react";
import type { NodeRunEvent } from "@/services/workflowRunStream";
import { applyNodeRun, LiveRun } from "../utils/liveRun";

/**
 * The live state of the test run in progress, fed by the streamed run's node events.
 *
 * `start()` begins a new run and returns the callback for its events; events of an earlier run
 * (a test started again before the last one answered) are ignored. Events are applied at most
 * once per animation frame, so a loop that runs thousands of nodes does not re-render for each.
 * `stop()` clears the run.
 */
export const useLiveRun = () => {
  const [liveRun, setLiveRun] = useState<LiveRun | null>(null);
  const runRef = useRef(0);
  const pendingRef = useRef<{ event: NodeRunEvent; seq: number }[]>([]);
  const seqRef = useRef(0);
  const frameRef = useRef<number | null>(null);

  const cancelFrame = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  };

  const flush = useCallback(() => {
    frameRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = [];
    if (!pending.length) return;
    setLiveRun((current) =>
      pending.reduce((run, { event, seq }) => applyNodeRun(run, event, seq), current ?? {})
    );
  }, []);

  const start = useCallback(() => {
    const run = ++runRef.current;
    cancelFrame();
    pendingRef.current = [];
    setLiveRun(null);
    return (event: NodeRunEvent) => {
      if (run !== runRef.current) return;
      pendingRef.current.push({ event, seq: ++seqRef.current });
      if (frameRef.current === null) frameRef.current = requestAnimationFrame(flush);
    };
  }, [flush]);

  const stop = useCallback(() => {
    runRef.current += 1;
    cancelFrame();
    pendingRef.current = [];
    setLiveRun(null);
  }, []);

  useEffect(() => cancelFrame, []);

  return { liveRun, start, stop };
};
