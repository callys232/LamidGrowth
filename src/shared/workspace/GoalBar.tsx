import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { Objective } from '../../types';
import { STAGE_LABEL } from './useActiveGoal';
import './goal-bar.css';

export type GoalBrief = {
  goal: { id: string; title: string; success: string; targetDate: string; priority: string };
  stage: string;
  /** The kind of goal, which shapes the guidance and suggested tools. */
  goalType?: string;
  advanceMode: 'block' | 'ask' | 'allow';
  guidance: string;
  next: { kind: 'tool'; id: string; code: string; title: string; accessible: boolean }[];
  results: {
    toolId: string;
    tool: string;
    status: string;
    conclusion: string;
    computedAt: string;
  }[];
};

/** "Working on: <goal>" — pick the goal once; every tool and the Companion work against it. */
export function GoalBar({
  goal,
  goals,
  onChange,
  refreshKey = 0,
  onBrief,
}: {
  goal: Objective | null;
  goals: Objective[];
  onChange: (goalId: string) => void;
  refreshKey?: number;
  onBrief?: (brief: GoalBrief | null) => void;
}) {
  const [brief, setBrief] = useState<GoalBrief | null>(null);
  useEffect(() => {
    if (!goal) {
      setBrief(null);
      onBrief?.(null);
      return;
    }
    let live = true;
    api<GoalBrief>(`/navigator/goals/${goal.id}/brief`)
      .then((b) => {
        if (!live) return;
        setBrief(b);
        onBrief?.(b);
      })
      .catch(() => live && setBrief(null));
    return () => {
      live = false;
    };
    // onBrief is a callback prop; re-fetching only when the goal or a refresh changes.
  }, [goal?.id, refreshKey]);

  if (!goals.length) return null;
  return (
    <div className="goal-bar">
      <label className="goal-bar-pick">
        <span>Working on</span>
        <select value={goal?.id ?? ''} onChange={(e) => onChange(e.target.value)}>
          {goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </select>
      </label>
      {brief && (
        <p className="goal-bar-status">
          <span className={`goal-bar-stage goal-stage-${brief.stage}`}>
            {STAGE_LABEL[brief.stage] ?? brief.stage}
          </span>
          <span>{brief.guidance}</span>
        </p>
      )}
    </div>
  );
}
