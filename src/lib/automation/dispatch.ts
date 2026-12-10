/**
 * Immediate n8n dispatch for committed loan notifications.
 *
 * Call pattern (see docs/features/supabase-notification-contract.md section 1):
 * the Next.js server mutation entry point runs the user-scoped loan RPC, and
 * after it commits, calls `dispatchLoanNotification` (or the non-throwing
 * `tryDispatchLoanNotification`) with the payload returned by the RPC.
 * Dispatch failure never rolls back the business transaction; it is logged
 * loudly and the committed event stays recoverable through the
 * pending-notifications recovery path.
 */

import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  signAutomationPayload,
} from "./hmac";
import {
  N8N_NOTIFY_WEBHOOK_PATH,
  canonicalNotificationBody,
  type LoanNotificationPayload,
} from "./notificationPayload";

export const DISPATCH_TIMEOUT_MS = 15_000;

export class NotificationDispatchError extends Error {
  readonly eventId: string;

  constructor(eventId: string, message: string) {
    super(message);
    this.name = "NotificationDispatchError";
    this.eventId = eventId;
  }
}

export type DispatchDeps = {
  fetchFn?: typeof fetch;
  nowSeconds?: number;
  env?: Record<string, string | undefined>;
};

export type DispatchResult = {
  ok: true;
  eventId: string;
  deliveredTo: string;
  status: number;
};

/**
 * Sign and POST one canonical notification to the n8n webhook.
 *
 * Throws NotificationDispatchError on missing configuration, network
 * failure, timeout, or a non-2xx response: failures must be loud, never
 * silently swallowed. Callers that must not fail the user-facing mutation
 * should use `tryDispatchLoanNotification` or catch the error themselves.
 */
export async function dispatchLoanNotification(
  payload: LoanNotificationPayload,
  deps: DispatchDeps = {},
): Promise<DispatchResult> {
  const env = deps.env ?? process.env;
  const fetchFn = deps.fetchFn ?? fetch;
  const baseUrl = env.N8N_WEBHOOK_BASE_URL;
  if (!baseUrl) {
    throw new NotificationDispatchError(
      payload.eventId,
      `N8N_WEBHOOK_BASE_URL is not configured; notification ${payload.eventId} cannot be delivered`,
    );
  }
  const secret = env.LENDLOOP_AUTOMATION_HMAC_SECRET;
  if (!secret) {
    throw new NotificationDispatchError(
      payload.eventId,
      `LENDLOOP_AUTOMATION_HMAC_SECRET is not configured; notification ${payload.eventId} cannot be signed`,
    );
  }
  const body = canonicalNotificationBody(payload);
  const timestampSeconds = deps.nowSeconds ?? Math.floor(Date.now() / 1000);
  const signature = signAutomationPayload(secret, timestampSeconds, body);
  const url = `${baseUrl.replace(/\/+$/, "")}${N8N_NOTIFY_WEBHOOK_PATH}`;

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [AUTOMATION_TIMESTAMP_HEADER]: String(timestampSeconds),
        [AUTOMATION_SIGNATURE_HEADER]: signature,
      },
      body,
      // Bounded delivery time; a hung endpoint must not pin the request.
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
  } catch (error) {
    throw new NotificationDispatchError(
      payload.eventId,
      `n8n notification webhook unreachable for event ${payload.eventId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  if (!response.ok) {
    throw new NotificationDispatchError(
      payload.eventId,
      `n8n notification webhook failed with status ${response.status} for event ${payload.eventId}`,
    );
  }
  return { ok: true, eventId: payload.eventId, deliveredTo: url, status: response.status };
}

export type TryDispatchResult =
  | DispatchResult
  | { ok: false; eventId: string; error: string };

/**
 * Best-effort variant for the post-commit call site: logs the failure loudly
 * (console.error, picked up by server log collection) and returns a result
 * object instead of throwing, so a notification outage never breaks the
 * business mutation response. The event remains recoverable via the
 * pending-notifications sweep.
 */
export async function tryDispatchLoanNotification(
  payload: LoanNotificationPayload,
  deps: DispatchDeps = {},
): Promise<TryDispatchResult> {
  try {
    return await dispatchLoanNotification(payload, deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`loan notification dispatch failed: ${message}`);
    return { ok: false, eventId: payload.eventId, error: message };
  }
}
