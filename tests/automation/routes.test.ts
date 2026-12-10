import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  signAutomationPayload,
} from "@/lib/automation/hmac";
import { UnknownLoanError, AutomationRpcError } from "@/lib/automation/serviceClient";
import { GET as getOverdue } from "@/app/api/automation/overdue/route";
import { POST as postReminderReceipt } from "@/app/api/automation/reminder-receipt/route";
import {
  GET as getNotificationReceipt,
  POST as postNotificationReceipt,
} from "@/app/api/automation/notification-receipt/route";
import { GET as getPendingNotifications } from "@/app/api/automation/pending-notifications/route";

const SECRET = "routes-test-hmac-secret";
const LOAN_ID = "3f6f6d3a-1c2b-4c5d-8e9f-0a1b2c3d4e5f";

const mocks = vi.hoisted(() => ({
  getOverdueDigest: vi.fn(),
  recordReminderReceipt: vi.fn(),
  notificationReceiptExists: vi.fn(),
  recordNotificationReceipt: vi.fn(),
  listPendingNotifications: vi.fn(),
  createAutomationServiceClient: vi.fn(),
}));

vi.mock("@/lib/automation/serviceClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/automation/serviceClient")>();
  return { ...actual, createAutomationServiceClient: mocks.createAutomationServiceClient };
});

beforeEach(() => {
  process.env.LENDLOOP_AUTOMATION_HMAC_SECRET = SECRET;
  mocks.createAutomationServiceClient.mockReturnValue({
    getOverdueDigest: mocks.getOverdueDigest,
    recordReminderReceipt: mocks.recordReminderReceipt,
    notificationReceiptExists: mocks.notificationReceiptExists,
    recordNotificationReceipt: mocks.recordNotificationReceipt,
    listPendingNotifications: mocks.listPendingNotifications,
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function signedRequest(
  url: string,
  options: { method?: string; body?: string } = {},
): Request {
  const rawBody = options.body ?? "";
  const timestampSeconds = Math.floor(Date.now() / 1000);
  return new Request(url, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      [AUTOMATION_TIMESTAMP_HEADER]: String(timestampSeconds),
      [AUTOMATION_SIGNATURE_HEADER]: signAutomationPayload(SECRET, timestampSeconds, rawBody),
    },
    ...(options.body !== undefined ? { body: options.body } : {}),
  });
}

describe("SA-ROUTE: authentication precedes everything", () => {
  it("SA-ROUTE-01 unsigned requests are 401 and never create a service client", async () => {
    const response = await getOverdue(
      new Request("http://localhost/api/automation/overdue", { method: "GET" }),
    );
    expect(response.status).toBe(401);
    expect(mocks.createAutomationServiceClient).not.toHaveBeenCalled();

    const unsignedPost = await postReminderReceipt(
      new Request("http://localhost/api/automation/reminder-receipt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loanId: LOAN_ID, utcDate: "2027-01-01" }),
      }),
    );
    expect(unsignedPost.status).toBe(401);
    expect(mocks.createAutomationServiceClient).not.toHaveBeenCalled();
  });

  it("SA-ROUTE-02 missing HMAC secret is a loud 500 with no service client", async () => {
    const saved = process.env.LENDLOOP_AUTOMATION_HMAC_SECRET;
    delete process.env.LENDLOOP_AUTOMATION_HMAC_SECRET;
    try {
      const response = await getOverdue(
        signedRequest("http://localhost/api/automation/overdue"),
      );
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({ error: "automation-secret-missing" });
      expect(mocks.createAutomationServiceClient).not.toHaveBeenCalled();
    } finally {
      process.env.LENDLOOP_AUTOMATION_HMAC_SECRET = saved;
    }
  });
});

describe("SA-ROUTE: overdue digest", () => {
  it("SA-ROUTE-03 returns the digest for an authentic request", async () => {
    const digest = {
      mode: "daily",
      now: 123,
      overdue: [{ loanId: LOAN_ID, listingName: "Drill" }],
    };
    mocks.getOverdueDigest.mockResolvedValue(digest);
    const response = await getOverdue(signedRequest("http://localhost/api/automation/overdue"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(digest);
    expect(mocks.getOverdueDigest).toHaveBeenCalledOnce();
  });

  it("SA-ROUTE-04 backend failures map to 500, not 401", async () => {
    mocks.getOverdueDigest.mockRejectedValue(new AutomationRpcError("boom", 500));
    const response = await getOverdue(signedRequest("http://localhost/api/automation/overdue"));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "automation-rpc-failed" });
  });
});

describe("SA-ROUTE: reminder receipt", () => {
  it("SA-ROUTE-05 happy path writes back and echoes the receipt result", async () => {
    mocks.recordReminderReceipt.mockResolvedValue({
      key: `overdue:${LOAN_ID}:2027-01-01`,
      inserted: true,
      receiptId: "r1",
    });
    const body = JSON.stringify({ loanId: LOAN_ID, utcDate: "2027-01-01", result: "logged" });
    const response = await postReminderReceipt(
      signedRequest("http://localhost/api/automation/reminder-receipt", { method: "POST", body }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      key: `overdue:${LOAN_ID}:2027-01-01`,
      inserted: true,
      receiptId: "r1",
    });
    expect(mocks.recordReminderReceipt).toHaveBeenCalledWith({
      loanId: LOAN_ID,
      utcDate: "2027-01-01",
      result: "logged",
    });
  });

  it("SA-ROUTE-06 malformed bodies are 400 before any backend call", async () => {
    for (const bad of [
      JSON.stringify({ loanId: "not-a-uuid", utcDate: "2027-01-01" }),
      JSON.stringify({ loanId: LOAN_ID, utcDate: "01-01-2027" }),
      JSON.stringify({ loanId: LOAN_ID }),
      "not json",
    ]) {
      const response = await postReminderReceipt(
        signedRequest("http://localhost/api/automation/reminder-receipt", {
          method: "POST",
          body: bad,
        }),
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: "malformed-body" });
    }
    expect(mocks.recordReminderReceipt).not.toHaveBeenCalled();
  });

  it("SA-ROUTE-07 unknown loans are a deterministic 400", async () => {
    mocks.recordReminderReceipt.mockRejectedValue(new UnknownLoanError("Loan not found"));
    const body = JSON.stringify({ loanId: LOAN_ID, utcDate: "2027-01-01" });
    const response = await postReminderReceipt(
      signedRequest("http://localhost/api/automation/reminder-receipt", { method: "POST", body }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "unknown-loan" });
  });
});

describe("SA-ROUTE: notification receipt", () => {
  it("SA-ROUTE-08 GET precheck reports existence; missing eventId is 400", async () => {
    mocks.notificationReceiptExists.mockResolvedValue({ exists: false });
    const missingParam = await getNotificationReceipt(
      signedRequest("http://localhost/api/automation/notification-receipt"),
    );
    expect(missingParam.status).toBe(400);

    const response = await getNotificationReceipt(
      signedRequest("http://localhost/api/automation/notification-receipt?eventId=evt-1"),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ exists: false });
    expect(mocks.notificationReceiptExists).toHaveBeenCalledWith("evt-1");
  });

  it("SA-ROUTE-09 POST write-back is idempotent and validated", async () => {
    mocks.recordNotificationReceipt.mockResolvedValue({
      key: "notify:evt-1",
      inserted: false,
      receiptId: "r1",
    });
    const body = JSON.stringify({ eventId: "evt-1", loanId: LOAN_ID });
    const response = await postNotificationReceipt(
      signedRequest("http://localhost/api/automation/notification-receipt", {
        method: "POST",
        body,
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, inserted: false });

    const malformed = await postNotificationReceipt(
      signedRequest("http://localhost/api/automation/notification-receipt", {
        method: "POST",
        body: JSON.stringify({ eventId: "evt-1", loanId: "not-a-uuid" }),
      }),
    );
    expect(malformed.status).toBe(400);
    expect(mocks.recordNotificationReceipt).toHaveBeenCalledTimes(1);
  });
});

describe("SA-ROUTE: pending notifications", () => {
  it("SA-ROUTE-10 enforces the fixed age window and bounded limit", async () => {
    mocks.listPendingNotifications.mockResolvedValue({ notifications: [] });

    const response = await getPendingNotifications(
      signedRequest("http://localhost/api/automation/pending-notifications"),
    );
    expect(response.status).toBe(200);
    expect(mocks.listPendingNotifications).toHaveBeenCalledWith({
      olderThanMs: 600_000,
      limit: 50,
    });

    await getPendingNotifications(
      signedRequest("http://localhost/api/automation/pending-notifications?limit=25"),
    );
    expect(mocks.listPendingNotifications).toHaveBeenLastCalledWith({
      olderThanMs: 600_000,
      limit: 25,
    });

    const tooBig = await getPendingNotifications(
      signedRequest("http://localhost/api/automation/pending-notifications?limit=500"),
    );
    expect(tooBig.status).toBe(400);
    const notNumeric = await getPendingNotifications(
      signedRequest("http://localhost/api/automation/pending-notifications?limit=all"),
    );
    expect(notNumeric.status).toBe(400);
  });
});
