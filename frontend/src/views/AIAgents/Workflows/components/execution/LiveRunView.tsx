import React, { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { Workflow } from '@/interfaces/workflow.interface';
import { buildExecutionViewModel } from '../../utils/executionView';
import { countLiveRun, LiveRun, liveRunAsResponse } from '../../utils/liveRun';
import ExecutionGraph from './ExecutionGraph';

const NO_SELECTION = () => {};

/**
 * A test run in progress, shown live on the workflow's graph: each node lights up as it runs,
 * then turns green (or red if it failed), and edges animate while data moves along them. Fed
 * by the streamed run's node events (useLiveRun); the finished run's Execution view replaces it.
 */
const LiveRunView: React.FC<{ liveRun: LiveRun; workflow: Workflow | null }> = ({ liveRun, workflow }) => {
  const model = useMemo(() => buildExecutionViewModel(liveRunAsResponse(liveRun), workflow), [liveRun, workflow]);
  const counts = countLiveRun(liveRun);

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span className="font-medium text-foreground">Running the workflow…</span>
        <span className="tabular-nums">
          {counts.completed} done
          {counts.running > 0 && ` · ${counts.running} running`}
          {counts.failed > 0 && (
            <span className="text-red-600 dark:text-red-400"> · {counts.failed} failed</span>
          )}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        <ExecutionGraph
          workflow={workflow}
          model={model}
          selectedNodeId={null}
          onSelectNode={NO_SELECTION}
          liveRun={liveRun}
        />
      </div>
    </div>
  );
};

export default LiveRunView;
