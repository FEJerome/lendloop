import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTOMATION_SIGNATURE_HEADER,
  AUTOMATION_TIMESTAMP_HEADER,
  signAutomationPayload,
} from "@/lib/automation/hmac";
import { verifyAutomationRequest } from "@/lib/automation/verifyRequest";

const SECRET = "verify-request-test-secret";

function signedHeaders(rawBody: string, timestampSeconds = Math.floor(Date.now() / 1000)) {
  return {
    [AUTOMATION_TIMESTAMP_HEADER]: String(timestampSeconds),
    [AUTOMATION_SIGNATURE_HEADER]: signAutomationPayload(SECRET, timestampSeconds, rawBody),
  };
}

function signedGet(rawBody = "", timestampSeconds = Math.floor(Date.now() / 1000)): Request {
  return new Request("http://localhost/api/automation/overdue", {
    method: "GET",
    headers: signedHeaders(rawBody, timestampSeconds),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SA-VERIFY: request verification wrapper", () => {
  it("SA-VERIFY-01 returns null for an authentic signed request", () => {
    expect(verifyAutomationRequest(signedGet(""), "", { LENDLOOP_AUTOMATION_HMAC_SECRET: SECRET }))
      .toBeNull();
  });

  it("SA-VERIFY-02 missing secret is a loud 500, never a bypass", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = verifyAutomationRequest(signedGet(""), "", {});
    expect(response).not.toBeNull();
    expect(response?.status).toBe(500);
    await expect(response?.json()).resolves.toEqual({ error: "automation-secret-missing" });
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("SA-VERIFY-03 unsigned, wrongly signed, and stale requests are 401", async () => {
    const env = { LENDLOOP_AUTOMATION_HMAC_SECRET: SECRET };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const unsigned = verifyAutomationRequest(
      new Request("http://localhost/api/automation/overdue", { method: "GET" }),
      "",
      env,
    );
    expect(unsigned?.status).toBe(401);
    await expect(unsigned?.json()).resolves.toEqual({ error: "missing-timestamp" });

    const wrong = verifyAutomationRequest(
      new Request("http://localhost/api/automation/overdue", {
        method: "GET",
        headers: {
          [AUTOMATION_TIMESTAMP_HEADER]: String(Math.floor(Date.now() / 1000)),
          [AUTOMATION_SIGNATURE_HEADER]: "0".repeat(64),
        },
      }),
      "",
      env,
    );
    expect(wrong?.status).toBe(401);
    await expect(wrong?.json()).resolves.toEqual({ error: "invalid-signature" });

    const staleTimestamp = Math.floor(Date.now() / 1000) - 400;
    const stale = verifyAutomationRequest(signedGet("", staleTimestamp), "", env);
    expect(stale?.status).toBe(401);
    await expect(stale?.json()).resolves.toEqual({ error: "stale-timestamp" });

    expect(warnSpy).toHaveBeenCalledTimes(3);
  });
});
