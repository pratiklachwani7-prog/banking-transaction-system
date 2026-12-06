const descriptions: Record<string, string> = {
  INSUFFICIENT_FUNDS: "This account does not have enough available funds.",
  ACCOUNT_UNAVAILABLE: "Both accounts must be active to move funds.",
  ACCOUNT_NOT_FOUND:
    "The account could not be found or is not available to you.",
  TRANSACTION_NOT_FOUND: "This transaction is not available to your profile.",
  IDEMPOTENCY_CONFLICT:
    "This request key was already used for different details. Review a new operation.",
  INVALID_REQUEST:
    "Some details are invalid. Check your entries and try again.",
  STALE_REVISION:
    "This account changed while you were reviewing it. Refresh the details before retrying.",
  INVALID_TRANSITION: "This account cannot make that state transition.",
  NONZERO_BALANCE: "Move all funds before closing this account.",
  PROTECTED_SYSTEM_ACCOUNT: "The fictional issuance account is protected.",
  ALREADY_REVERSED: "This transfer already has a compensating reversal.",
  REVERSAL_NOT_ELIGIBLE: "Only a completed ordinary transfer can be reversed.",
  RETRY_SAME_KEY:
    "The result is uncertain. Retry this saved request to check it safely.",
  INCOMPATIBLE_DATA:
    "Financial data needs an integrity review. No automatic repair was performed.",
};
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(
      descriptions[code] || message || "The request could not be completed.",
    );
  }
}
export async function api<T = Record<string, unknown>>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      credentials: "same-origin",
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new ApiError(
      0,
      "NETWORK",
      "Connection interrupted. Your saved financial request can be retried safely.",
    );
  }
  if (response.status === 401)
    window.dispatchEvent(new Event("session-expired"));
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError(
      response.status,
      "MALFORMED_RESPONSE",
      "Unexpected server response. Please retry when connected.",
    );
  }
  if (!response.ok) {
    const data = body as { code?: string; message?: string };
    throw new ApiError(
      response.status,
      data?.code || `HTTP_${response.status}`,
      data?.message,
    );
  }
  if (!body || typeof body !== "object")
    throw new ApiError(
      response.status,
      "MALFORMED_RESPONSE",
      "Unexpected server response.",
    );
  return body as T;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
export class PendingOperation {
  private current: { fingerprint: string; key: string } | null = null;
  prepare<T extends Record<string, unknown>>(
    actor: string,
    payload: T,
  ): T & { idempotencyKey: string } {
    const fingerprint = JSON.stringify([actor, canonical(payload)]);
    if (this.current?.fingerprint !== fingerprint)
      this.current = { fingerprint, key: crypto.randomUUID() };
    return { ...payload, idempotencyKey: this.current.key };
  }
  clear() {
    this.current = null;
  }
}
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The request could not be completed.";
}
