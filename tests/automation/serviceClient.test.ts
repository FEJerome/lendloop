import { describe, expect, it, vi } from "vitest";
import {
  AutomationConfigError,
  AutomationRpcError,
  UnknownLoanError,
  createAutomationServiceClient,
} from "@/lib/automation/serviceClient";

const ENV: Record<string, string | undefined> = {
  SUPABASE_URL: "http://127.0.0.1:54321/",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests",
};

function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function lastCall(fetchFn: ReturnType<typeof vi.fn>): { url: string; init: RequestInit } {
  const [url, init] = fetchFn.mock.calls.at(-1) as unknown as [string, RequestInit];
  return { url, init };
}

describe("SA-CLIENT: service client factory", () => {
  it("SA-CLIENT-01 missing configuration fails loudly before any request", () => {
    expect(() => createAutomationServiceClient({})).toThrow(AutomationConfigError);
    expect(() =>
      createAutomationServiceClient({ SUPABASE_URL: "http://127.0.0.1:54321" }),
    ).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("SA-CLIENT-02 RPC calls hit the PostgREST rpc surface with the service key", async () => {
    const digest = { mode: "daily", now: 123, overdue: [] };
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(jsonOk(digest));
    const client = createAutomationServiceClient(ENV, fetchFn);

    await expect(client.getOverdueDigest()).resolves.toEqual(digest);
    const { url, init } = lastCall(fetchFn);
    expect(url).toBe("http://127.0.0.1:54321/rest/v1/rpc/get_overdue_digest");
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe("service-role-key-for-tests");
    expect(headers.authorization).toBe("Bearer service-role-key-for-tests");
    expect(init.body).toBe("{}");
  });

  it("SA-CLIENT-03 receipt write-backs send snake_case arguments", async () => {
    const receipt = { key: "overdue:loan-1:2027-01-01", inserted: true, receiptId: "r1" };
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(jsonOk(receipt)));
    const client = createAutomationServiceClient(ENV, fetchFn);

    await expect(
      client.recordReminderReceipt({ loanId: "loan-1", utcDate: "2027-01-01", result: "logged" }),
    ).resolves.toEqual(receipt);
    expect(lastCall(fetchFn).init.body).toBe(
      JSON.stringify({ loan_id: "loan-1", utc_date: "2027-01-01", result: "logged" }),
    );

    await expect(
      client.recordNotificationReceipt({ eventId: "evt-1", loanId: "loan-1" }),
    ).resolves.toEqual(receipt);
    expect(lastCall(fetchFn).init.body).toBe(
      JSON.stringify({ event_id: "evt-1", loan_id: "loan-1", result: null }),
    );
  });

  it("SA-CLIENT-04 pending notifications pass the age window and limit", async () => {
    const notification = {
      eventId: "evt-1",
      loanId: "loan-1",
      type: "requested",
      listingName: "Drill",
      recipientDisplayName: "Alice",
      message: "msg",
    };
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(jsonOk({ notifications: [notification] }));
    const client = createAutomationServiceClient(ENV, fetchFn);

    await expect(
      client.listPendingNotifications({ olderThanMs: 600_000, limit: 50 }),
    ).resolves.toEqual({ notifications: [notification] });
    expect(lastCall(fetchFn).init.body).toBe(
      JSON.stringify({ older_than_ms: 600_000, max_rows: 50 }),
    );
  });

  it("SA-CLIENT-05 malformed pending payloads are loud, never silently dropped", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      jsonOk({ notifications: [{ eventId: "evt-1" }] }),
    );
    const client = createAutomationServiceClient(ENV, fetchFn);
    await expect(
      client.listPendingNotifications({ olderThanMs: 600_000, limit: 50 }),
    ).rejects.toThrow(AutomationRpcError);
  });

  it("SA-CLIENT-06 maps deterministic loan errors to UnknownLoanError", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "P0001", message: "Loan not found" }), { status: 400 }),
    );
    const client = createAutomationServiceClient(ENV, fetchFn);
    await expect(client.notificationReceiptExists("evt-1")).rejects.toThrow(UnknownLoanError);
  });

  it("SA-CLIENT-07 maps other RPC failures to AutomationRpcError with status", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "PGRST301", message: "boom" }), { status: 500 }),
    );
    const client = createAutomationServiceClient(ENV, fetchFn);
    const failure = await client.getOverdueDigest().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AutomationRpcError);
    expect((failure as AutomationRpcError).status).toBe(500);
    expect((failure as AutomationRpcError).message).toContain("boom");
  });

  it("SA-CLIENT-08 network failure is a loud AutomationRpcError", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new Error("socket hangup"));
    const client = createAutomationServiceClient(ENV, fetchFn);
    await expect(client.getOverdueDigest()).rejects.toThrow(/unreachable/);
  });
});
