import type { NextFetchEvent } from "next/server";
import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { clerkMiddlewareMock } = vi.hoisted(() => ({
  clerkMiddlewareMock: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: clerkMiddlewareMock,
}));

import middleware from "../../src/middleware";

const event = {} as NextFetchEvent;

function request(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/?category=Garden", { headers });
}

function respondWith(response: NextResponse | null) {
  clerkMiddlewareMock.mockReturnValue(async () => response);
}

describe("BASE-MW Clerk same-URL rewrite continuation", () => {
  beforeEach(() => {
    clerkMiddlewareMock.mockReset();
  });

  it("BASE-MW-01/02 converts a same-URL rewrite and forwards overridden request headers", async () => {
    const response = NextResponse.next({
      headers: {
        "x-middleware-rewrite": "http://localhost:3000/?category=Garden",
        "x-middleware-override-headers": "x-clerk-auth, x-remove",
        "x-middleware-request-x-clerk-auth": "verified-test-identity",
        "x-test-response": "preserved",
      },
    });
    respondWith(response);

    const result = await middleware(request({
      "x-clerk-auth": "stale",
      "x-remove": "must-be-removed",
    }), event);

    expect(result.headers.get("x-middleware-rewrite"), "Same-URL rewrite header was not removed").toBeNull();
    expect(result.headers.get("x-middleware-request-x-clerk-auth")).toBe("verified-test-identity");
    expect(result.headers.get("x-middleware-request-x-remove")).toBeNull();
    expect(result.headers.get("x-test-response")).toBe("preserved");
    expect(result.headers.get("x-middleware-override-headers")).toContain("x-clerk-auth");
  });

  it("BASE-MW-03 preserves a different-URL rewrite untouched", async () => {
    const response = NextResponse.next({
      headers: { "x-middleware-rewrite": "http://localhost:3000/other" },
    });
    respondWith(response);

    const result = await middleware(request(), event);

    expect(result).toBe(response);
    expect(result.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/other");
  });

  it("BASE-MW-03 preserves a non-200 same-URL response untouched", async () => {
    const response = new NextResponse(null, {
      status: 307,
      headers: { "x-middleware-rewrite": "http://localhost:3000/?category=Garden" },
    });
    respondWith(response);

    expect(await middleware(request(), event)).toBe(response);
  });

  it("BASE-MW-04 falls back to a normal continuation when Clerk returns no response", async () => {
    respondWith(null);

    const result = await middleware(request(), event);

    expect(result.status).toBe(200);
    expect(result.headers.get("x-middleware-rewrite")).toBeNull();
  });
});
