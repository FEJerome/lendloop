import { describe, expect, it } from "vitest";
import {
  canonicalNotificationBody,
  isLoanNotificationPayload,
  type LoanNotificationPayload,
} from "@/lib/automation/notificationPayload";

// Golden payload: the exact wire bytes are pinned so any drift between this
// serializer and the n8n verify node fails loudly here first.
const GOLDEN_PAYLOAD: LoanNotificationPayload = {
  eventId: "evt-1",
  loanId: "loan-1",
  type: "requested",
  listingName: "Cordless drill",
  recipientDisplayName: "Alice",
  message: 'Bob requested to borrow "Cordless drill".',
};
const GOLDEN_BODY =
  '{"eventId":"evt-1","loanId":"loan-1","type":"requested","listingName":"Cordless drill","recipientDisplayName":"Alice","message":"Bob requested to borrow \\"Cordless drill\\"."}';

describe("SA-PAYLOAD: canonical notification body", () => {
  it("SA-PAYLOAD-01 matches the pinned golden wire string", () => {
    expect(canonicalNotificationBody(GOLDEN_PAYLOAD)).toBe(GOLDEN_BODY);
  });

  it("SA-PAYLOAD-02 key order is fixed regardless of input object key order", () => {
    const shuffled = {
      message: GOLDEN_PAYLOAD.message,
      recipientDisplayName: GOLDEN_PAYLOAD.recipientDisplayName,
      listingName: GOLDEN_PAYLOAD.listingName,
      type: GOLDEN_PAYLOAD.type,
      loanId: GOLDEN_PAYLOAD.loanId,
      eventId: GOLDEN_PAYLOAD.eventId,
    };
    expect(canonicalNotificationBody(shuffled)).toBe(GOLDEN_BODY);
  });

  it("SA-PAYLOAD-03 extra input fields never leak into the wire form", () => {
    const withExtra = { ...GOLDEN_PAYLOAD, internalNote: "do-not-ship" };
    expect(canonicalNotificationBody(withExtra)).toBe(GOLDEN_BODY);
  });
});

describe("SA-PAYLOAD: payload guard", () => {
  it("SA-PAYLOAD-04 accepts the golden payload and rejects malformed shapes", () => {
    expect(isLoanNotificationPayload(GOLDEN_PAYLOAD)).toBe(true);
    expect(isLoanNotificationPayload(null)).toBe(false);
    expect(isLoanNotificationPayload("evt-1")).toBe(false);
    expect(isLoanNotificationPayload({ ...GOLDEN_PAYLOAD, type: "exploded" })).toBe(false);
    expect(isLoanNotificationPayload({ ...GOLDEN_PAYLOAD, message: 42 })).toBe(false);
    const missingField: Record<string, unknown> = { ...GOLDEN_PAYLOAD };
    delete missingField.message;
    expect(isLoanNotificationPayload(missingField)).toBe(false);
  });
});
