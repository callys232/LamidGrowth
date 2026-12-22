import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../api';
import { Button } from '../../../shared/ui/Button';
import { Field } from '../../../shared/ui/Field';
import type { Objective } from '../../../types';
import { useWorkspace } from '../../workspace/components/WorkspaceShell';

type PlanStep = {
  id: string;
  kind: 'tool' | 'specialist' | 'action' | 'review' | 'wait';
  ref: string;
  title: string;
  rationale: string;
  dependsOn: string[];
  ready: boolean;
  needs: string;
};
type Plan = {
  id: string;
  version: number;
  goalId: string;
  goalType: string;
  method: 'ai' | 'template';
  summary: string;
  steps: PlanStep[];
  assumptions: string[];
  dropped: string[];
  status: 'proposed' | 'adopted' | 'dismissed';
  workflowId: string | null;
  outcome?: 'completed' | 'abandoned';
  pointsCharged?: number;
};
type SessionStep = {
  step: number;
  tool: string;
  label: string;
  thought: string;
  ref?: string | null;
  points: number;
  output: unknown;
};
type Session = {
  id: string;
  version: number;
  question: string;
  status: 'completed' | 'stopped' | 'awaiting_approval' | 'running';
  pending: { tool: string; label: string; cost: number; thought: string; input: unknown } | null;
  stopReason: string;
  answer: string;
  steps: SessionStep[];
  pointsSpent: number;
};

const KIND_LABEL: Record<PlanStep['kind'], string> = {
  tool: 'Tool',
  specialist: 'Specialist',
  action: 'Task',
  review: 'Review',
  wait: 'Wait',
};

/** Plan a goal with AI, adopt the plan as a workflow, and run multi-step sessions about it. */
export function GoalOrchestrator({ goal }: { goal: Objective | null }) {
  const { state, notify } = useWorkspace();
  const canAdopt = state.permissions.includes('workspace:manage');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rated, setRated] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!goal) return setPlans([]);
    api<Plan[]>(`/orchestrator/plans?goalId=${goal.id}`, undefined, 'GET')
      .then(setPlans)
      .catch(() => setPlans([]));
  }, [goal?.id]);

  async function run<T>(work: () => Promise<T>) {
    setBusy(true);
    setError('');
    try {
      return await work();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  const plan = (mode: 'ai' | 'template') =>
    run(async () => {
      if (!goal) return;
      const created = await api<Plan>('/orchestrator/plans', {
        goalId: goal.id,
        mode,
        consent: mode === 'ai',
      });
      setPlans((current) => [created, ...current]);
      notify(
        created.pointsCharged
          ? `Plan ready (${created.pointsCharged} points). Review it before adopting.`
          : 'Plan ready. Review it before adopting.',
      );
    });

  const adopt = (p: Plan) =>
    run(async () => {
      await api(`/orchestrator/plans/${p.id}/adopt`, { version: p.version });
      setPlans(await api<Plan[]>(`/orchestrator/plans?goalId=${p.goalId}`, undefined, 'GET'));
      notify('Plan adopted as a draft workflow. Start it from Workflows when you are ready.');
    });

  const dismiss = (p: Plan) =>
    run(async () => {
      await api(`/orchestrator/plans/${p.id}/dismiss`, { version: p.version });
      setPlans((current) => current.map((x) => (x.id === p.id ? { ...x, status: 'dismissed' } : x)));
    });

  const rate = (source: 'plan' | 'session', sourceId: string, toolRef: string, outcome: string) =>
    run(async () => {
      await api('/orchestrator/feedback', { source, sourceId, toolRef, outcome });
      setRated((current) => ({ ...current, [`${sourceId}:${toolRef}`]: outcome }));
    });

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (data.get('consent') !== 'on') return setError('Confirm consent to share context with AI.');
    const result = await run(() =>
      api<Session>('/orchestrator/sessions', {
        question: data.get('question'),
        consent: true,
        maxSteps: Number(data.get('maxSteps')),
        pointsBudget: Number(data.get('pointsBudget')),
        ...(goal ? { goalId: goal.id } : {}),
      }),
    );
    if (result) setSession(result);
  }

  const decide = (decision: 'approve' | 'decline' | 'stop') =>
    run(async () => {
      if (!session) return;
      setSession(
        await api<Session>(`/orchestrator/sessions/${session.id}/decide`, {
          version: session.version,
          decision,
        }),
      );
    });

  const latest = plans.find((p) => p.status === 'proposed') ?? plans[0];
  const verdict = (sourceId: string, ref: string) => rated[`${sourceId}:${ref}`];

  return (
    <section className="panel goal-orchestrator">
      <h2>Plan and work through this goal</h2>
      {error && <p className="form-error">{error}</p>}

      {goal ? (
        <div className="goal-orchestrator-actions">
          <Button disabled={busy} onClick={() => void plan('ai')}>
            Plan with AI
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void plan('template')}>
            Free starting plan
          </Button>
        </div>
      ) : (
        <p>Pick a goal above to plan it.</p>
      )}

      {latest && (
        <article className="goal-orchestrator-plan">
          <p>
            <strong>{latest.method === 'ai' ? 'AI plan' : 'Starting plan'}</strong> ·{' '}
            {latest.status}
            {latest.outcome ? ` · workflow ${latest.outcome}` : ''}
          </p>
          <p>{latest.summary}</p>
          <ol>
            {latest.steps.map((s) => (
              <li key={s.id}>
                <span className="goal-orchestrator-kind">{KIND_LABEL[s.kind]}</span>{' '}
                <strong>{s.title}</strong>
                {s.dependsOn.length > 0 && <em> after {s.dependsOn.join(', ')}</em>}
                {s.rationale && <p>{s.rationale}</p>}
                {!s.ready && <p className="form-error">Needs input first: {s.needs}</p>}
                {(s.kind === 'tool' || s.kind === 'specialist') && (
                  <span className="goal-orchestrator-rate">
                    {verdict(latest.id, s.ref) ? (
                      'Thanks, noted.'
                    ) : (
                      <>
                        Useful?{' '}
                        <button type="button" disabled={busy} onClick={() => void rate('plan', latest.id, s.ref, 'helpful')}>
                          Yes
                        </button>{' '}
                        <button type="button" disabled={busy} onClick={() => void rate('plan', latest.id, s.ref, 'not_helpful')}>
                          No
                        </button>
                      </>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {latest.dropped.length > 0 && (
            <p className="goal-orchestrator-note">
              Left out {latest.dropped.length} suggestion(s) that were not available here.
            </p>
          )}
          {latest.status === 'proposed' && (
            <div className="goal-orchestrator-actions">
              {canAdopt && (
                <Button disabled={busy} onClick={() => void adopt(latest)}>
                  Adopt as workflow
                </Button>
              )}
              <Button variant="secondary" disabled={busy} onClick={() => void dismiss(latest)}>
                Dismiss
              </Button>
            </div>
          )}
          {latest.status === 'adopted' && (
            <p className="goal-orchestrator-note">
              Adopted as a draft workflow. Nothing runs until you start it, and changes still wait
              for your approval.
            </p>
          )}
        </article>
      )}

      <form className="goal-orchestrator-session" onSubmit={ask}>
        <h3>Work it through step by step</h3>
        <p>
          The AI looks things up, runs tools and asks specialists, one step at a time, within the
          limits you set. Steps your AI settings mark “ask” wait for your approval. It cannot change
          your goals, actions or workflows.
        </p>
        <Field label="Question">
          <textarea name="question" required maxLength={2000} rows={2} />
        </Field>
        <div className="goal-orchestrator-limits">
          <Field label="Most steps">
            <input name="maxSteps" type="number" min={1} max={6} defaultValue={4} />
          </Field>
          <Field label="Points budget">
            <input name="pointsBudget" type="number" min={10} max={10000} defaultValue={100} />
          </Field>
        </div>
        <label className="checkbox-field">
          <input name="consent" type="checkbox" /> Share this workspace's context with external AI
          for this session
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? 'Working…' : 'Start session'}
        </Button>
      </form>

      {session && (
        <article className="goal-orchestrator-result" aria-live="polite">
          <p>
            <strong>
              {session.status === 'completed'
                ? 'Answer'
                : session.status === 'awaiting_approval'
                  ? 'Waiting for your approval'
                  : 'Stopped'}
            </strong>{' '}
            · {session.pointsSpent} points so far
          </p>
          {session.status === 'awaiting_approval' && session.pending ? (
            <div className="goal-orchestrator-pending">
              <p>
                Next step: <strong>{session.pending.label}</strong>
                {session.pending.cost > 0 ? ` (${session.pending.cost} points)` : ''}
              </p>
              <p>{session.pending.thought}</p>
              <div className="goal-orchestrator-actions">
                <Button disabled={busy} onClick={() => void decide('approve')}>
                  Approve
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => void decide('decline')}>
                  Skip this step
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => void decide('stop')}>
                  Stop session
                </Button>
              </div>
            </div>
          ) : (
            <p className="goal-orchestrator-answer">{session.answer}</p>
          )}
          <details>
            <summary>How it got there ({session.steps.length} steps)</summary>
            <ol>
              {session.steps.map((s) => (
                <li key={s.step}>
                  <strong>{s.label}</strong> {s.points ? `(${s.points} points)` : ''}
                  <p>{s.thought}</p>
                  {s.ref &&
                    (verdict(session.id, s.ref) ? (
                      <span className="goal-orchestrator-rate">Thanks, noted.</span>
                    ) : (
                      <span className="goal-orchestrator-rate">
                        Useful?{' '}
                        <button type="button" disabled={busy} onClick={() => void rate('session', session.id, s.ref!, 'helpful')}>
                          Yes
                        </button>{' '}
                        <button type="button" disabled={busy} onClick={() => void rate('session', session.id, s.ref!, 'not_helpful')}>
                          No
                        </button>
                      </span>
                    ))}
                </li>
              ))}
            </ol>
          </details>
        </article>
      )}
    </section>
  );
}
