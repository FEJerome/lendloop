import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createServerClientMock, getUserMock } = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
  getUserMock: vi.fn(async () => ({ data: { user: null }, error: null })),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

import { updateSession } from "../../src/lib/supabase/middleware";

function requestWithCookies(cookies: Record<string, string> = {}) {
  const request = new NextRequest("http://localhost:3000/?category=Garden");
  for (const [name, value] of Object.entries(cookies)) {
    request.cookies.set(name, value);
  }
  return request;
}

describe("BASE-MW Supabase session refresh plumbing", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    createServerClientMock.mockReset();
    getUserMock.mockClear();
    createServerClientMock.mockImplementation((_url: string, _key: string, options: unknown) => {
      (createServerClientMock as unknown as { lastOptions: unknown }).lastOptions = options;
      return { auth: { getUser: getUserMock } };
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("BASE-MW-01 refreshes the session on every request and returns a continuation", async () => {
    const response = await updateSession(requestWithCookies({ "sb-access": "token" }));

    expect(getUserMock, "Middleware must touch auth so the session is refreshed").toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    const options = (createServerClientMock as unknown as { lastOptions: { cookies: { getAll(): unknown } } }).lastOptions;
    expect(options.cookies.getAll()).toEqual([{ name: "sb-access", value: "token" }]);
  });

  it("BASE-MW-02 forwards refreshed cookies to both the request and the response", async () => {
    const request = requestWithCookies({ "sb-access": "stale" });
    const responsePromise = updateSession(request);
    const options = (createServerClientMock as unknown as {
      lastOptions: { cookies: { setAll(cookies: { name: string; value: string; options?: Record<string, unknown> }[]): void } };
    }).lastOptions;

    options.cookies.setAll([{ name: "sb-access", value: "fresh", options: { path: "/" } }]);

    const response = await responsePromise;
    expect(request.cookies.get("sb-access")?.value, "Downstream server code must see the refreshed cookie").toBe("fresh");
    expect(response.cookies.get("sb-access")?.value, "The browser must receive the refreshed cookie").toBe("fresh");
  });

  it("BASE-MW-03 fails loudly when Supabase env is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    await expect(updateSession(requestWithCookies())).rejects.toThrow("NEXT_PUBLIC_SUPABASE_URL");
  });
});
