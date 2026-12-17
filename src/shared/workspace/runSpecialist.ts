import { api } from '../../api';

type SpecialistReply = { runId: string | null; response: string; confirmationRequired?: boolean };

/** Runs a Companion specialist from a button. When the workspace's AI settings ask first, the
 * person sees which specialist and what it costs, and nothing runs or is charged unless they
 * agree. Returns null when they decline. */
export async function runSpecialist<T extends SpecialistReply>(
  body: Record<string, unknown>,
): Promise<T | null> {
  const first = await api<T>('/companion/messages', body);
  if (!first.confirmationRequired) return first;
  if (!window.confirm(first.response)) return null;
  return api<T>('/companion/messages', { ...body, confirm: true });
}
