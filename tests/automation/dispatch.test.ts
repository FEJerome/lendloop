import { describe, expect, it, vi } from "vitest";
import {
  DISPATCH_TIMEOUT_MS,
  NotificationDispatchError,
  dispatchLoanNotification,
  tryDispatchLoanNotification,
} from "@/lib/automation/dispatch";
import { signAutomationPayload } from "@/lib/automation/hmac";
import { canonicalNotificationBody, type LoanNotificationPayload } from "@/lib/automation/notificationPayload";

const SECRET = "dispatch-test-secret";
const ENV: Record<string, string | undefined> = {
  N8N_WEBHOOK_BASE_URL: "http://127.0.0.1:5678/",
  LENDLOOP_AUTOMATION_HMAC_SECRET: SECRET,
};
const NOW = 1_800_000_000;

const PAYLOAD: LoanNotificationPayload = {
  eventId: "evt-1",
  loanId: "loan-1",
  type: "requested",
  listingName: "Cordless drill",
  recipientDisplayName: "Alice",
  message: 'Bob requested to borrow "Cordless drill".',
};

function okResponse(): Response {
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}

describe("SA-DISPATCH: dispatchLoanNotification", () => {
  it("SA-DISPATCH-01 posts the canonical body with a valid signature", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(okResponse());
    const result = await dispatchLoanNotification(PAYLOAD, {
      fetchFn,
      nowSeconds: NOW,
      env: ENV,
    });

    expect(result).toEqual({
      ok: true,
      eventId: "evt-1",
      deliveredTo: "http://127.0.0.1:5678/webhook/lendloop-notify",
      status: 200,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:5678/webhook/lendloop-notify");
    const expectedBody = canonicalNotificationBody(PAYLOAD);
    expect(init?.body).toBe(expectedBody);
    const headers = init?.headers as Record<string, string>;
    expect(headers["x-lendloop-timestamp"]).toBe(String(NOW));
    expect(headers["x-lendloop-signature"]).toBe(signAutomationPayload(SECRET, NOW, expectedBody));
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("SA-DISPATCH-02 throws loudly on non-2xx, naming the event and status", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: "invalid-signature" }), { status: 401 }),
    );
    const failure = await dispatchLoanNotification(PAYLOAD, {
      fetchFn,
      nowSeconds: NOW,
      env: ENV,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(NotificationDispatchError);
    expect((failure as Error).message).toContain("401");
    expect((failure as Error).message).toContain("evt-1");
  });

  it("SA-DISPATCH-03 throws loudly on network failure", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new Error("connection refused"));
    await expect(
      dispatchLoanNotification(PAYLOAD, { fetchFn, nowSeconds: NOW, env: ENV }),
    ).rejects.toThrow(/evt-1/);
  });

  it("SA-DISPATCH-04 missing configuration fails before any network call", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    await expect(
      dispatchLoanNotification(PAYLOAD, {
        fetchFn,
        env: { LENDLOOP_AUTOMATION_HMAC_SECRET: SECRET },
      }),
    ).rejects.toThrow(/N8N_WEBHOOK_BASE_URL/);
    await expect(
      dispatchLoanNotification(PAYLOAD, {
        fetchFn,
        env: { N8N_WEBHOOK_BASE_URL: "http://127.0.0.1:5678" },
      }),
    ).rejects.toThrow(/LENDLOOP_AUTOMATION_HMAC_SECRET/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("SA-DISPATCH-05 the timeout is bounded", () => {
    expect(DISPATCH_TIMEOUT_MS).toBe(15_000);
  });
});

describe("SA-DISPATCH: tryDispatchLoanNotification", () => {
  it("SA-DISPATCH-06 returns a failure result and logs instead of throwing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new Error("connection refused"));
    const result = await tryDispatchLoanNotification(PAYLOAD, {
      fetchFn,
      nowSeconds: NOW,
      env: ENV,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.eventId).toBe("evt-1");
      expect(result.error).toContain("connection refused");
    }
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain("evt-1");
  });
});
