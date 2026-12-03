/**
 * Shared HMAC-SHA256 signing for the LendLoop <-> n8n automation channel.
 *
 * Scheme: the sender sets `X-LendLoop-Timestamp` (Unix seconds) and
 * `X-LendLoop-Signature` = hex HMAC-SHA256 of `${timestamp}.${rawBody}`.
 * The verifier rejects timestamp skew beyond MAX_TIMESTAMP_SKEW_SECONDS
 * (replay resistance) and any signature mismatch. Both directions use the
 * same secret (LENDLOOP_AUTOMATION_HMAC_SECRET); see
 * docs/features/automation-contract-draft.md.
 *
 * Runs in the Convex runtime, so it uses WebCrypto (crypto.subtle), never
 * the Node crypto module.
 */

export const AUTOMATION_TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const AUTOMATION_SIGNATURE_HEADER = "x-lendloop-signature";
export const MAX_TIMESTAMP_SKEW_SECONDS = 300;

const HEX_PATTERN = /^[0-9a-f]{64}$/;

async function hmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Lowercase hex HMAC-SHA256 of `${timestampSeconds}.${rawBody}`. */
export async function signAutomationPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string,
): Promise<string> {
  const key = await hmacKey(secret);
  const payload = new TextEncoder().encode(`${timestampSeconds}.${rawBody}`);
  return toHex(await crypto.subtle.sign("HMAC", key, payload));
}

/** Constant-time comparison of two equal-length hex digests. */
function hexDigestsEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

export type AutomationSignatureVerdict =
  | { ok: true }
  | { ok: false; reason: "missing-timestamp" | "stale-timestamp" | "invalid-signature" };

/**
 * Verify one signed automation request. `nowSeconds` is injectable so tests
 * can pin the clock; callers default it to the real time.
 */
export async function verifyAutomationSignature(args: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  nowSeconds?: number;
}): Promise<AutomationSignatureVerdict> {
  const { secret, timestamp, signature, rawBody } = args;
  const nowSeconds = args.nowSeconds ?? Math.floor(Date.now() / 1000);
  const timestampSeconds = timestamp === null ? NaN : Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) {
    return { ok: false, reason: "missing-timestamp" };
  }
  if (Math.abs(nowSeconds - timestampSeconds) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, reason: "stale-timestamp" };
  }
  const expected = await signAutomationPayload(secret, timestampSeconds, rawBody);
  const presented = (signature ?? "").toLowerCase();
  if (!HEX_PATTERN.test(presented) || !hexDigestsEqual(expected, presented)) {
    return { ok: false, reason: "invalid-signature" };
  }
  return { ok: true };
}
