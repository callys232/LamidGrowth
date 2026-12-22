import { api } from '../../api';

/** Client for the Goal Navigator (server: src/app/goalNavigator.mjs). */
export type NavigatorSuggestion =
  | {
      kind: 'tool';
      id: string;
      code: string;
      title: string;
      why: string;
      area: string;
      pointsCost: number;
      accessible: boolean;
      prefilled: boolean;
    }
  | { kind: 'specialist'; id: string; title: string; why: string }
  | { kind: 'area'; id: string; title: string; why: string; href: string };

export type NavigatorRoute = {
  goal: {
    id: string;
    title: string;
    stage: string;
    matchedBy: 'selected' | 'message';
    /** The kind of goal (career, fundraising, compliance…), which shapes its next steps. */
    goalType: string;
  } | null;
  captureGoal: { title: string; goalType: string | null } | null;
  nextMove: { stage: string; goalType: string; guidance: string } | null;
  suggestions: NavigatorSuggestion[];
  reply: string;
};

export type NavigatorPrefill = {
  source: 'previous_run' | 'goal' | 'none';
  input: Record<string, unknown> | null;
  filled: string[];
  at?: string;
};

/** What a completed tool run did (or proposes to do) to the goal it was run for. */
export type GoalAdvance = {
  mode: 'ask' | 'allow';
  applied: boolean;
  goalId: string;
  toolId?: string;
  from: string;
  to: string;
  reason: string;
};

export const routeRequest = (message: string, goalId?: string) =>
  api<NavigatorRoute>(
    '/navigator/route',
    { message, ...(goalId ? { goalId } : {}), page: window.location.pathname },
    'POST',
  );

export const fetchPrefill = (code: string, goalId: string) =>
  api<NavigatorPrefill>(
    `/navigator/prefill?tool=${encodeURIComponent(code)}&goalId=${encodeURIComponent(goalId)}`,
  );

export const captureGoal = (message: string) =>
  api<{ id: string; title: string }>('/navigator/goals', { message }, 'POST');

export const confirmAdvance = (advance: GoalAdvance, runId: string) =>
  api<{ goalId: string; from: string; to: string }>(
    `/navigator/goals/${advance.goalId}/advance`,
    { toolId: advance.toolId, runId, from: advance.from, to: advance.to },
    'POST',
  );
