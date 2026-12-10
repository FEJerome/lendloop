import { describe, expect, it } from "vitest";
import { PUBLIC_LISTING_COLUMNS } from "@/lib/database.types";
import { createListing, listMyListings, listPublicListings } from "@/lib/queries";
import { ContractDriftError, mapPublicListing } from "@/lib/loanViews";
import { createFakeRpcClient, createFakeTableClient } from "../helpers/supabaseFake";

const SIX_COLUMNS = "id, name, category, condition, description, status";

function publicRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "listing-1",
    name: "Cordless drill",
    category: "DIY & repair",
    condition: "good",
    description: "A tested drill with two batteries.",
    status: "available",
    ...overrides,
  };
}

describe("BASE-PUB public listing contracts", () => {
  it("BASE-PUB-01/02 selects exactly the six granted columns and maps only those keys", async () => {
    const client = createFakeTableClient({ rows: [publicRow()] });

    const rows = await listPublicListings(client as never);

    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].table).toBe("listings");
    expect(
      client.calls[0].select,
      "Public select must name the six granted columns; select=* fails at the permission layer",
    ).toBe(SIX_COLUMNS);
    expect(client.calls[0].filters).toEqual([
      { op: "eq", column: "status", value: "available" },
      { op: "is", column: "deleted_at", value: null },
    ]);
    expect(Object.keys(rows[0]).sort()).toEqual([...Object.keys(publicRow())].sort());
    expect(rows[0]).not.toHaveProperty("ownerId");
    expect(rows[0]).not.toHaveProperty("owner_id");
    expect(rows[0]).not.toHaveProperty("deletedAt");
    expect(rows[0]).not.toHaveProperty("deleted_at");
  });

  it("BASE-PUB-01 guard: a drifted public row (private column leaked) is rejected loudly", () => {
    expect(
      () => mapPublicListing(publicRow({ owner_id: "user-1" })),
      "Public response fields drifted",
    ).toThrow(ContractDriftError);
    expect(() => mapPublicListing({ ...publicRow(), id: undefined as never })).toThrow(ContractDriftError);
  });

  it("BASE-PUB-03 filters by category only when a filter is active", async () => {
    const client = createFakeTableClient({ rows: [] });

    await listPublicListings(client as never, "Garden");
    await listPublicListings(client as never);

    expect(client.calls[0].filters).toContainEqual({ op: "eq", column: "category", value: "Garden" });
    expect(client.calls[1].filters).toHaveLength(2); // status + deleted_at only
  });

  it("BASE-PUB-05 propagates PostgREST errors verbatim for humanError", async () => {
    const client = createFakeTableClient({
      rows: [],
      error: { message: "permission denied for table listings" },
    });
    await expect(listPublicListings(client as never)).rejects.toThrow("permission denied for table listings");
  });

  it("PUBLIC_LISTING_COLUMNS stays pinned to the grant list", () => {
    expect(PUBLIC_LISTING_COLUMNS).toBe(SIX_COLUMNS);
  });
});

describe("BASE-MINE owner-scoped listing contracts", () => {
  it("BASE-MINE-01 reads own listings through the RPC and maps snake_case fields", async () => {
    const client = createFakeRpcClient({
      list_my_listings: () => ({
        data: [{
          id: "listing-1",
          owner_id: "user-alice",
          name: "Alice drill",
          category: "DIY & repair",
          condition: "good",
          description: "A tested drill with two batteries.",
          status: "available",
          deleted_at: null,
          created_at: "2026-12-10T00:00:00.000Z",
        }],
      }),
    });

    const rows = await listMyListings(client as never);

    expect(client.calls).toEqual([{ fn: "list_my_listings", args: undefined }]);
    expect(rows[0]).toMatchObject({
      id: "listing-1",
      ownerId: "user-alice",
      deletedAt: null,
      createdAt: "2026-12-10T00:00:00.000Z",
    });
  });

  it("BASE-MINE-02 propagates the unauthenticated rejection verbatim", async () => {
    const client = createFakeRpcClient({
      list_my_listings: () => ({ error: { message: "Not authenticated", code: "42501" } }),
    });
    await expect(listMyListings(client as never)).rejects.toThrow("Not authenticated");
  });
});

describe("BASE-CREATE listing mutation contracts", () => {
  it("BASE-CREATE-01 sends the RPC with p_* args and returns the new listing id", async () => {
    const client = createFakeRpcClient({
      create_listing: () => ({ data: { listing_id: "listing-new" } }),
    });

    const result = await createListing(client as never, {
      name: "  Cordless drill  ",
      category: "DIY & repair",
      condition: "good",
      description: "A tested drill with two batteries.",
    });

    expect(client.calls).toEqual([{
      fn: "create_listing",
      args: {
        p_name: "  Cordless drill  ",
        p_category: "DIY & repair",
        p_condition: "good",
        p_description: "A tested drill with two batteries.",
      },
    }]);
    expect(result).toEqual({ listingId: "listing-new" });
  });

  it("BASE-CREATE-02 surfaces the database validation message verbatim", async () => {
    const client = createFakeRpcClient({
      create_listing: () => ({ error: { message: "Tool name must be between 2 and 80 characters" } }),
    });
    await expect(createListing(client as never, {
      name: "a",
      category: "DIY & repair",
      condition: "good",
      description: "A tested drill with two batteries.",
    })).rejects.toThrow("Tool name must be between 2 and 80 characters");
  });

  it("BASE-CREATE-05 fails loudly when the RPC result loses listing_id", async () => {
    const client = createFakeRpcClient({ create_listing: () => ({ data: {} }) });
    await expect(createListing(client as never, {
      name: "Cordless drill",
      category: "DIY & repair",
      condition: "good",
      description: "A tested drill with two batteries.",
    })).rejects.toThrow("listing_id");
  });
});
