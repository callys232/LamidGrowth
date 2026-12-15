import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../../api';
import { useWorkspace } from '../../workspace/components/WorkspaceShell';
import { useActiveGoal } from '../../../shared/workspace/useActiveGoal';
import { routeRequest, type NavigatorSuggestion } from '../../../shared/workspace/navigator';
import type { Objective } from '../../../types';

const NO_GOALS: Objective[] = [];

export type AgentManifest = {
  id: string;
  name: string;
  engine: string;
  authorityBand: 'A1' | 'A2' | 'A3';
  humanGate: 'none' | 'confirm' | 'approve';
  pointsCost: number;
};

function timestamp() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export type ChatTurn = {
  role: 'user' | 'agent';
  text: string;
  at: string;
  agentId?: string;
  runId?: string;
  humanGate?: AgentManifest['humanGate'];
  pointsCharged?: number;
  balance?: number;
  evidence?: unknown;
  signedBy?: string[];
  humanHandoffRequested?: boolean;
  /** Tools, specialists or areas that take this request further for the active goal. */
  suggestions?: NavigatorSuggestion[];
};

export const documentAgentIds = new Set([
  'proposal-drafter',
  'scope-builder',
  'sow-builder',
  'brief-builder',
  'deliverable-builder',
  'acceptance-builder',
  'change-order',
  'quote-generator',
  'estimate-generator',
  'invoice-generator',
]);

type CompanionResponse = {
  runId: string;
  agentId: string;
  response: string;
  pointsCharged: number;
  balance: number;
  toolCalls: Array<{ toolId: string; input: unknown }>;
  evidence: unknown;
  humanHandoffRequested?: boolean;
  handoffId?: string;
  /** Nothing ran yet: the person's AI settings (or the agent's own gate) want approval first. */
  confirmationRequired?: boolean;
};

export function useCompanionChat(agents: AgentManifest[]) {
  const workspace = useWorkspace();
  const notify = workspace?.notify ?? (() => {});
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [params] = useSearchParams();
  // A request handed over from elsewhere (e.g. a Tools-page suggestion) arrives ready to send.
  const [draft, setDraft] = useState(() => params.get('ask') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const [agentId, setAgentId] = useState(() => params.get('agent') || 'auto');
  useEffect(() => {
    // Also when a suggestion hands a request over while this page is already open.
    const ask = params.get('ask');
    const agent = params.get('agent');
    if (ask) setDraft(ask);
    if (agent) setAgentId(agent);
  }, [params]);
  // The goal being worked on travels with every message, so it is never typed in again.
  const { goal, goals, setGoal } = useActiveGoal(
    workspace?.state.workspace.id ?? '',
    workspace?.state.objectives ?? NO_GOALS,
  );
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    api<
      Array<{
        runId: string;
        agentId: string;
        input: { message: string };
        output: { response?: string; error?: string };
        status: string;
      }>
    >('/companion/history')
      .then((rows) => {
        if (active)
          setTurns(
            rows.flatMap((row) => [
              { role: 'user' as const, text: row.input.message, at: timestamp() },
              {
                role: 'agent' as const,
                text: row.output?.response || row.output?.error || `Request ${row.status}`,
                at: timestamp(),
                agentId: row.agentId,
                runId: row.status === 'completed' ? row.runId : undefined,
              },
            ]),
          );
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspace?.state.workspace.id]);
  const pending = useRef<{
    message: string;
    consent: boolean;
    agentId: string;
    key: string;
  } | null>(null);

  // A request that is waiting for the person to approve it before anything runs or is charged.
  const [awaiting, setAwaiting] = useState<{ message: string; agentId: string } | null>(null);

  /** Sends the draft, or — with `approval` — re-sends a request the person has just approved. */
  async function send(approval?: { message: string; agentId: string }) {
    const message = approval ? approval.message : draft.trim();
    if (!message || busy || loading) return;
    const target = approval ? approval.agentId : agentId;
    if (!approval) {
      setDraft('');
      setTurns((prev) => [...prev, { role: 'user', text: message, at: timestamp() }]);
    }
    setError('');
    setAwaiting(null);
    setBusy(true);
    try {
      if (
        approval ||
        !pending.current ||
        pending.current.message !== message ||
        pending.current.consent !== consent ||
        pending.current.agentId !== target
      )
        pending.current = { message, consent, agentId: target, key: crypto.randomUUID() };
      const result = await api<CompanionResponse>(
        '/companion/messages',
        {
          message,
          consent,
          agentId: target,
          page: window.location.pathname,
          ...(goal ? { objectiveId: goal.id } : {}),
          ...(approval ? { confirm: true } : {}),
        },
        'POST',
        pending.current.key,
      );
      pending.current = null;
      if (result.confirmationRequired) setAwaiting({ message, agentId: result.agentId });
      const manifest = agents.find((agent) => agent.id === result.agentId);
      setTurns((prev) => [
        ...prev,
        {
          role: 'agent',
          text: result.response,
          at: timestamp(),
          agentId: result.agentId,
          runId: result.runId,
          humanGate: manifest?.humanGate,
          pointsCharged: result.pointsCharged,
          balance: result.balance,
          evidence: result.evidence,
          signedBy: [],
          humanHandoffRequested: result.humanHandoffRequested,
        },
      ]);
      // Tailored next moves for this request and goal; the answer stands on its own without them.
      routeRequest(message, goal?.id)
        .then((route) => {
          const suggestions = route.suggestions.filter(
            (s) => !(s.kind === 'specialist' && s.id === result.agentId),
          );
          if (!suggestions.length) return;
          setTurns((prev) =>
            prev.map((turn) =>
              turn.role === 'agent' && turn.runId === result.runId && turn.text === result.response
                ? { ...turn, suggestions }
                : turn,
            ),
          );
        })
        .catch(() => {});
      if (manifest?.humanGate && manifest.humanGate !== 'none')
        notify('This agent may propose changes that still require your approval.');
      if (result.humanHandoffRequested)
        notify('This also went to a qualified human expert for review.');
    } catch (e) {
      if (!approval) setDraft(message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sign(runId: string, signerName: string) {
    try {
      await api(`/agent-runs/${runId}/signatures`, { signerName });
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setTurns((prev) =>
      prev.map((turn) =>
        turn.runId === runId ? { ...turn, signedBy: [...(turn.signedBy ?? []), signerName] } : turn,
      ),
    );
  }

  return {
    awaiting,
    approve: () => (awaiting ? send(awaiting) : Promise.resolve()),
    dismissApproval: () => setAwaiting(null),
    turns,
    draft,
    setDraft,
    busy: busy || loading,
    error,
    send,
    sign,
    consent,
    setConsent,
    agentId,
    setAgentId,
    goal,
    goals,
    setGoal,
  };
}
