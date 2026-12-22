import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Objective } from '../../types';

/** The goal the person is working on right now, shared by every screen in the workspace (tools,
 * Companion…) so a goal entered once is never asked for again. Remembered per workspace in this
 * browser; when nothing is remembered, the highest-priority active goal is used. */
const EVENT = 'lamid:active-goal';
const keyFor = (workspaceId: string) => `lamid.activeGoal.${workspaceId}`;
const RANK = { High: 0, Medium: 1, Low: 2 } as const;

function read(workspaceId: string): string {
  try {
    return localStorage.getItem(keyFor(workspaceId)) ?? '';
  } catch {
    return '';
  }
}

export function useActiveGoal(workspaceId: string, objectives: Objective[]) {
  const [stored, setStored] = useState(() => read(workspaceId));

  useEffect(() => {
    setStored(read(workspaceId));
    const sync = (e: Event) => {
      const detail = (e as CustomEvent<{ workspaceId: string; goalId: string }>).detail;
      if (detail?.workspaceId === workspaceId) setStored(detail.goalId);
    };
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, [workspaceId]);

  const open = useMemo(
    () =>
      objectives
        .filter((o) => o.status !== 'Complete')
        .sort((a, b) => RANK[a.priority] - RANK[b.priority]),
    [objectives],
  );
  const goal = open.find((o) => o.id === stored) ?? open[0] ?? null;

  const setGoal = useCallback(
    (goalId: string) => {
      try {
        localStorage.setItem(keyFor(workspaceId), goalId);
      } catch {
        /* Private mode: the choice lasts for this page only. */
      }
      setStored(goalId);
      window.dispatchEvent(new CustomEvent(EVENT, { detail: { workspaceId, goalId } }));
    },
    [workspaceId],
  );

  return { goal, goals: open, setGoal };
}

export const STAGE_LABEL: Record<string, string> = {
  captured: 'Just captured',
  clarified: 'Clarified',
  baseline_established: 'Baseline set',
  path_defined: 'Path defined',
  active: 'Active',
  progressing: 'Progressing',
  at_risk: 'At risk',
  blocked: 'Blocked',
  adapted: 'Adapted',
  achieved: 'Achieved',
  superseded: 'Superseded',
  abandoned: 'Abandoned',
};
