import { describe, expect, it } from "vitest";
import { getMyProfile } from "@/lib/queries";
import { ContractDriftError, mapProfile } from "@/lib/loanViews";
import { createFakeRpcClient } from "../helpers/supabaseFake";

describe("BASE-ID profile contracts", () => {
  it("BASE-ID-06 returns null for anonymous callers and missing profiles (no ensure step exists)", async () => {
    const client = createFakeRpcClient({ get_my_profile: () => ({ data: null }) });
    expect(await getMyProfile(client as never)).toBeNull();
    expect(client.calls).toEqual([{ fn: "get_my_profile", args: undefined }]);
  });

  it("BASE-ID-01 maps the profile row to the application shape", async () => {
    const client = createFakeRpcClient({
      get_my_profile: () => ({
        data: { role: "user", trusted_lender: false, display_name: "Alice Example" },
      }),
    });

    expect(await getMyProfile(client as never)).toEqual({
      role: "user",
      trustedLender: false,
      displayName: "Alice Example",
    });
  });

  it("BASE-ID-03 reflects the server-managed admin role (set only by the bootstrap allowlist)", async () => {
    const client = createFakeRpcClient({
      get_my_profile: () => ({
        data: { role: "admin", trusted_lender: true, display_name: "Admin Example" },
      }),
    });
    expect(await getMyProfile(client as never)).toMatchObject({ role: "admin", trustedLender: true });
  });

  it("BASE-ID-07 rejects drifted profile payloads loudly", () => {
    expect(() => mapProfile({ role: "superuser", trusted_lender: false, display_name: "X" }))
      .toThrow(ContractDriftError);
    expect(() => mapProfile({ trusted_lender: false, display_name: "X" })).toThrow(ContractDriftError);
  });
});
