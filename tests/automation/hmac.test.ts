import { describe, expect, it } from "vitest";
import {
  MAX_TIMESTAMP_SKEW_SECONDS,
  signAutomationPayload,
  verifyAutomationSignature,
} from "@/lib/automation/hmac";

const GOLDEN_SECRET = "golden-vector-hmac-secret";
const GOLDEN_TIMESTAMP = 1_800_000_000;
// Exact canonical body produced by canonicalNotificationBody for the golden
// payload in notificationPayload.test.ts; cross-checked there.
const GOLDEN_BODY =
  '{"eventId":"evt-1","loanId":"loan-1","type":"requested","listingName":"Cordless drill","recipientDisplayName":"Alice","message":"Bob requested to borrow \\"Cordless drill\\"."}';
// Computed once with node:crypto createHmac('sha256') and pinned here. If this
// vector ever changes, the n8n verify node must change with it.
const GOLDEN_HEX = "d61f6a77935beef0a723f1189022277aed411805ce1bae0ea64cd067b3e57d67";

const TEST_SECRET = "contract-test-hmac-secret";

describe("SA-HMAC: golden vector", () => {
  it("SA-HMAC-01 signing matches the pinned golden hex digest", () => {
    expect(signAutomationPayload(GOLDEN_SECRET, GOLDEN_TIMESTAMP, GOLDEN_BODY)).toBe(GOLDEN_HEX);
  });

  it("SA-HMAC-02 the golden vector verifies end to end", () => {
    const verdict = verifyAutomationSignature({
      secret: GOLDEN_SECRET,
      timestamp: String(GOLDEN_TIMESTAMP),
      signature: GOLDEN_HEX,
      rawBody: GOLDEN_BODY,
      nowSeconds: GOLDEN_TIMESTAMP,
    });
    expect(verdict).toEqual({ ok: true });
  });
});

describe("SA-HMAC: verification rejections", () => {
  const now = 1_800_000_000;
  const rawBody = JSON.stringify({ loanId: "abc", utcDate: "2027-01-01" });

  it("SA-HMAC-03 accepts a valid signature at the skew boundary, rejects beyond it", () => {
    const atEdge = signAutomationPayload(TEST_SECRET, now - MAX_TIMESTAMP_SKEW_SECONDS, rawBody);
    expect(
      verifyAutomationSignature({
        secret: TEST_SECRET,
        timestamp: String(now - MAX_TIMESTAMP_SKEW_SECONDS),
        signature: atEdge,
        rawBody,
        nowSeconds: now,
      }),
    ).toEqual({ ok: true });

    const stale = verifyAutomationSignature({
      secret: TEST_SECRET,
      timestamp: String(now - MAX_TIMESTAMP_SKEW_SECONDS - 1),
      signature: atEdge,
      rawBody,
      nowSeconds: now,
    });
    expect(stale).toEqual({ ok: false, reason: "stale-timestamp" });
  });

  it("SA-HMAC-04 rejects tampered bodies, wrong secrets, missing and malformed input", () => {
    const signature = signAutomationPayload(TEST_SECRET, now, rawBody);

    const tampered = verifyAutomationSignature({
      secret: TEST_SECRET,
      timestamp: String(now),
      signature,
      rawBody: `${rawBody} `,
      nowSeconds: now,
    });
    expect(tampered).toEqual({ ok: false, reason: "invalid-signature" });

    const wrongSecret = verifyAutomationSignature({
      secret: "other-secret",
      timestamp: String(now),
      signature,
      rawBody,
      nowSeconds: now,
    });
    expect(wrongSecret).toEqual({ ok: false, reason: "invalid-signature" });

    const missing = verifyAutomationSignature({
      secret: TEST_SECRET,
      timestamp: null,
      signature,
      rawBody,
      nowSeconds: now,
    });
    expect(missing).toEqual({ ok: false, reason: "missing-timestamp" });

    const nonNumeric = verifyAutomationSignature({
      secret: TEST_SECRET,
      timestamp: "soon",
      signature,
      rawBody,
      nowSeconds: now,
    });
    expect(nonNumeric).toEqual({ ok: false, reason: "missing-timestamp" });

    const nonHex = verifyAutomationSignature({
      secret: TEST_SECRET,
      timestamp: String(now),
      signature: "not-hex",
      rawBody,
      nowSeconds: now,
    });
    expect(nonHex).toEqual({ ok: false, reason: "invalid-signature" });
  });

  it("SA-HMAC-05 accepts uppercase hex signatures (presented case is normalized)", () => {
    const signature = signAutomationPayload(TEST_SECRET, now, rawBody).toUpperCase();
    expect(
      verifyAutomationSignature({
        secret: TEST_SECRET,
        timestamp: String(now),
        signature,
        rawBody,
        nowSeconds: now,
      }),
    ).toEqual({ ok: true });
  });
});
