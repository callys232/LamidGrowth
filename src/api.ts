import type { ZodType } from 'zod';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public requestId?: string,
  ) {
    super(message);
  }
}
let workspaceScope: string | undefined;
export function setWorkspaceScope(id: string) {
  workspaceScope = id;
}
// Empty (default) means the API is same-origin — built into this same server, as today. Set to
// the backend's origin (e.g. https://api.lamidgrowth.com, no trailing slash) only when the
// frontend is deployed separately from the backend (e.g. Vercel + a standalone API host).
const apiBase = import.meta.env?.VITE_API_BASE_URL || '';
/** Use the same API origin for downloads and JSON requests on split-host deployments. */
export function apiUrl(path: string) {
  const sample = /^\/agent-runs\/(demo-[^/]+)\/pdf$/.exec(path);
  if (sample) {
    const pdf = sessionStorage.getItem(`lamid-demo-document:${sample[1]}`);
    if (pdf) return pdf;
  }
  return `${apiBase.replace(/\/$/, '')}/api${path}`;
}

/** A replacement for the network: given the request, resolve the parsed JSON or throw ApiError.
 * The public demo sets one so workspace operations run on sample data. Verified access,
 * progress synchronization, diagnostics and engine calculation use the dedicated demo API. */
export type ApiTransport = (request: {
  path: string;
  method: string;
  body?: unknown;
}) => Promise<unknown>;
let transport: ApiTransport | null = null;
export function setApiTransport(next: ApiTransport | null) {
  transport = next;
}

export async function api<T>(
  path: string,
  body?: unknown,
  method = 'POST',
  idempotencyKey?: string,
): Promise<T> {
  if (transport)
    return (await transport({ path, method: body === undefined ? 'GET' : method, body })) as T;
  return networkApi<T>(path, body, method, idempotencyKey);
}

/** Validate responses at important API boundaries rather than trusting a TypeScript cast. */
export async function apiValidated<T>(path: string, schema: ZodType<T>): Promise<T> {
  const response = await api<unknown>(path);
  const result = await schema.safeParseAsync(response);
  if (!result.success)
    throw new ApiError(`The server returned an invalid response for ${path}.`, 502);
  return result.data;
}

/** Always reaches the server, including when workspace requests use the demo sandbox. */
export async function networkApi<T>(
  path: string,
  body?: unknown,
  method = 'POST',
  idempotencyKey?: string,
): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method: body === undefined ? 'GET' : method,
    credentials: apiBase ? 'include' : 'same-origin',
    headers:
      body === undefined
        ? {}
        : {
            'Content-Type': 'application/json',
            ...(workspaceScope ? { 'X-Workspace-Id': workspaceScope } : {}),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
          },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const requestId = response.headers.get('x-request-id') || undefined;
  let data: { error?: string } & Record<string, unknown>;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      'The server sent an unexpected response. Please try again.',
      response.status,
      requestId,
    );
  }
  if (!response.ok)
    throw new ApiError(
      data.error || 'Unable to complete this request.',
      response.status,
      typeof data.requestId === 'string' ? data.requestId : requestId,
    );
  return data as T;
}
