/**
 * Shared authentication for the /api/automation/* route handlers.
 *
 * Semantics (uniform across every automation endpoint):
 * - 500 `automation-secret-missing`: LENDLOOP_AUTOMATION_HMAC_SECRET is not
 *   configured. Loud fail; verification is never bypassed.
 * - 401 with the verifier reason: missing-timestamp, stale-timestamp, or
 *   invalid-signature. Rejected requests perform no writes.
 * - null: the request is authentic and the caller may proceed.
 *
 * The raw body is read exactly once (Request bodies are single-use streams);
 * GET requests sign the empty string. Every rejection is logged so failures
 * stay visible in server logs.
 */

import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  verifyAutomationSignature,
} from "./hmac";

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function verifyAutomationRequest(
  request: Request,
  rawBody: string,
  env: Record<string, string | undefined> = process.env,
): Response | null {
  const secret = env.LENDLOOP_AUTOMATION_HMAC_SECRET;
  if (!secret) {
    console.error(
      "automation request rejected: LENDLOOP_AUTOMATION_HMAC_SECRET is not configured",
    );
    return jsonResponse(500, { error: "automation-secret-missing" });
  }
  const verification = verifyAutomationSignature({
    secret,
    timestamp: request.headers.get(AUTOMATION_TIMESTAMP_HEADER),
    signature: request.headers.get(AUTOMATION_SIGNATURE_HEADER),
    rawBody,
  });
  if (!verification.ok) {
    console.warn(`automation request rejected: ${verification.reason}`);
    return jsonResponse(401, { error: verification.reason });
  }
  return null;
}

/** Read the raw body once, then verify. Convenience wrapper for handlers. */
export async function readAndVerifyAutomationRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<{ rawBody: string; rejection: Response | null }> {
  const rawBody = await request.text();
  return { rawBody, rejection: verifyAutomationRequest(request, rawBody, env) };
}

export function parseJsonBody(rawBody: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
