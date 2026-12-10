/**
 * Shared HMAC-SHA256 signing for the LendLoop <-> n8n automation channel
 * (Next.js/Supabase implementation).
 *
 * Scheme: the sender sets `X-LendLoop-Timestamp` (Unix seconds) and
 * `X-LendLoop-Signature` = hex HMAC-SHA256 of `${timestamp}.${rawBody}`.
 * The verifier rejects timestamp skew beyond MAX_TIMESTAMP_SKEW_SECONDS
 * (replay resistance) and any signature mismatch. Both directions use the
 * same secret (LENDLOOP_AUTOMATION_HMAC_SECRET); see
 * docs/features/supabase-notification-contract.md.
 *
 * This module runs only in the Next.js Node.js server runtime (route
 * handlers and server-side dispatch), so it uses the node:crypto module.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const AUTOMATION_TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const AUTOMATION_SIGNATURE_HEADER = "x-lendloop-signature";
export const MAX_TIMESTAMP_SKEW_SECONDS = 300;

const HEX_PATTERN = /^[0-9a-f]{64}$/;

/** Lowercase hex HMAC-SHA256 of `${timestampSeconds}.${rawBody}`. */
export function signAutomationPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string,
): string {
  return createHmac("sha256", secret).update(`${timestampSeconds}.${rawBody}`).digest("hex");
}

/** Constant-time comparison of two equal-length hex digests. */
function hexDigestsEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export type AutomationSignatureVerdict =
  | { ok: true }
  | { ok: false; reason: "missing-timestamp" | "stale-timestamp" | "invalid-signature" };

/**
 * Verify one signed automation request. `nowSeconds` is injectable so tests
 * can pin the clock; callers default it to the real time.
 */
export function verifyAutomationSignature(args: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  nowSeconds?: number;
}): AutomationSignatureVerdict {
  const { secret, timestamp, signature, rawBody } = args;
  const nowSeconds = args.nowSeconds ?? Math.floor(Date.now() / 1000);
  const timestampSeconds = timestamp === null ? NaN : Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) {
    return { ok: false, reason: "missing-timestamp" };
  }
  if (Math.abs(nowSeconds - timestampSeconds) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, reason: "stale-timestamp" };
  }
  const expected = signAutomationPayload(secret, timestampSeconds, rawBody);
  const presented = (signature ?? "").toLowerCase();
  if (!HEX_PATTERN.test(presented) || !hexDigestsEqual(expected, presented)) {
    return { ok: false, reason: "invalid-signature" };
  }
  return { ok: true };
}
