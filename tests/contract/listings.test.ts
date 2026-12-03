import { describe, expect, it } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { createTest, identities, validListing } from "../helpers/convex";

async function seedUsers(t: ReturnType<typeof createTest>) {
  return await t.run(async (ctx) => {
    const insertUser = (clerkUserId: string, displayName: string) => ctx.db.insert("users", {
      clerkUserId,
      role: "user",
      trustedLender: false,
      displayName,
      createdAt: 1,
    });
    return {
      aliceId: await insertUser(identities.alice.subject, identities.alice.name),
      bobId: await insertUser(identities.bob.subject, identities.bob.name),
    };
  });
}

async function seedListing(
  t: ReturnType<typeof createTest>,
  ownerId: Id<"users">,
  overrides: Partial<{
    name: string;
    category: string;
    status: "available" | "unavailable";
    deletedAt: number;
    createdAt: number;
  }> = {},
) {
  return await t.run(async (ctx) => ctx.db.insert("listings", {
    ownerId,
    name: "Cordless drill",
    category: "DIY & repair",
    condition: "good",
    description: "A fixture with sufficient detail.",
    status: "available",
    createdAt: 1,
    ...overrides,
  }));
}

describe("BASE-PUB public listing contracts", () => {
  it("BASE-PUB-01/02 returns only live available listings with an exact public-field whitelist", async () => {
    const t = createTest();
    const { aliceId } = await seedUsers(t);
    const availableDiy = await seedListing(t, aliceId, { name: "Public drill", createdAt: 1 });
    const availableGarden = await seedListing(t, aliceId, {
      name: "Public mower",
      category: "Garden",
      createdAt: 2,
    });
    await seedListing(t, aliceId, { name: "Unavailable drill", status: "unavailable", createdAt: 3 });
    await seedListing(t, aliceId, { name: "Deleted drill", deletedAt: 10, createdAt: 4 });

    const rows = await t.query(api.listings.listPublic, {});

    expect(rows.map((row) => row._id).sort()).toEqual([availableDiy, availableGarden].sort());
    for (const row of rows) {
      expect(Object.keys(row).sort(), "Public response fields drifted").toEqual([
        "_id",
        "category",
        "condition",
        "description",
        "name",
        "status",
      ]);
      expect(row).not.toHaveProperty("ownerId");
      expect(row).not.toHaveProperty("createdAt");
      expect(row).not.toHaveProperty("deletedAt");
    }
  });

  it("BASE-PUB-04 excludes an epoch-zero soft deletion", async () => {
    const t = createTest();
    const { aliceId } = await seedUsers(t);
    const available = await seedListing(t, aliceId, { name: "Public drill", createdAt: 1 });
    await seedListing(t, aliceId, { name: "Epoch-deleted drill", deletedAt: 0, createdAt: 2 });

    const rows = await t.query(api.listings.listPublic, {});

    expect(
      rows.map((row) => row._id),
      "Epoch-zero soft-deleted listing became public",
    ).toEqual([available]);
  });

  it("BASE-PUB-03 filters by category and returns an empty array for an empty category", async () => {
    const t = createTest();
    const { aliceId } = await seedUsers(t);
    const garden = await seedListing(t, aliceId, { name: "Garden mower", category: "Garden" });
    await seedListing(t, aliceId, { name: "Kitchen stove", category: "Kitchen" });

    const gardenRows = await t.query(api.listings.listPublic, { category: "Garden" });
    expect(gardenRows.map((row) => row._id)).toEqual([garden]);
    expect(await t.query(api.listings.listPublic, { category: "Outdoor" })).toEqual([]);
  });
});

describe("BASE-MINE owner-scoped listing contracts", () => {
  it("BASE-MINE-01 isolates each owner's records", async () => {
    const t = createTest();
    const { aliceId, bobId } = await seedUsers(t);
    const aliceListing = await seedListing(t, aliceId, { name: "Alice drill" });
    const bobListing = await seedListing(t, bobId, { name: "Bob ladder" });

    const aliceRows = await t.withIdentity(identities.alice).query(api.listings.listMine, {});
    const bobRows = await t.withIdentity(identities.bob).query(api.listings.listMine, {});

    expect(
      aliceRows.map((row) => row._id),
      "Owner-scoped query leaked another owner's listing",
    ).toEqual([aliceListing]);
    expect(bobRows.map((row) => row._id)).toEqual([bobListing]);
    expect(aliceRows[0]).toMatchObject({ ownerId: aliceId, name: "Alice drill" });
    expect(bobRows[0]).toMatchObject({ ownerId: bobId, name: "Bob ladder" });
  });
});

describe("BASE-CREATE listing mutation contracts", () => {
  it("BASE-CREATE-01 trims valid input and assigns the current owner and available status", async () => {
    const t = createTest();
    const alice = t.withIdentity(identities.alice);

    const listingId = await alice.mutation(api.listings.create, {
      ...validListing,
      name: "  Cordless drill  ",
      description: "  A tested drill with two batteries.  ",
    });

    const stored = await t.run(async (ctx) => ctx.db.get(listingId));
    const owner = await t.run(async (ctx) => ctx.db.get(stored!.ownerId));
    expect(stored).toMatchObject({
      name: "Cordless drill",
      description: "A tested drill with two batteries.",
      status: "available",
      category: "DIY & repair",
      condition: "good",
    });
    expect(owner).toMatchObject({ clerkUserId: identities.alice.subject });
    expect(stored!.createdAt).toEqual(expect.any(Number));
  });

  it.each([
    { label: "too short after trim", name: "  a  ", valid: false },
    { label: "minimum length", name: "ab", valid: true },
    { label: "maximum length", name: "a".repeat(80), valid: true },
    { label: "above maximum", name: "a".repeat(81), valid: false },
  ])("BASE-CREATE-02 validates name boundaries: $label", async ({ name, valid }) => {
    const t = createTest();
    const request = t.withIdentity(identities.alice).mutation(api.listings.create, {
      ...validListing,
      name,
    });

    if (valid) await expect(request).resolves.toEqual(expect.anything());
    else await expect(request).rejects.toThrow("Tool name must be between 2 and 80 characters");
    expect(await t.run(async (ctx) => ctx.db.query("listings").collect())).toHaveLength(valid ? 1 : 0);
  });

  it.each([
    { label: "too short after trim", description: "  short  ", valid: false },
    { label: "minimum length", description: "a".repeat(10), valid: true },
    { label: "maximum length", description: "a".repeat(300), valid: true },
    { label: "above maximum", description: "a".repeat(301), valid: false },
  ])("BASE-CREATE-02 validates description boundaries: $label", async ({ description, valid }) => {
    const t = createTest();
    const request = t.withIdentity(identities.alice).mutation(api.listings.create, {
      ...validListing,
      description,
    });

    if (valid) await expect(request).resolves.toEqual(expect.anything());
    else await expect(request).rejects.toThrow("Description must be between 10 and 300 characters");
    expect(await t.run(async (ctx) => ctx.db.query("listings").collect())).toHaveLength(valid ? 1 : 0);
  });

  it("BASE-CREATE-03/04 rejects invalid enum values without writing a listing", async () => {
    const t = createTest();
    const alice = t.withIdentity(identities.alice);

    await expect(alice.mutation(api.listings.create, {
      ...validListing,
      category: "Space",
    } as never)).rejects.toThrow();
    await expect(alice.mutation(api.listings.create, {
      ...validListing,
      condition: "broken",
    } as never)).rejects.toThrow();
    expect(await t.run(async (ctx) => ctx.db.query("listings").collect())).toHaveLength(0);
  });
});
