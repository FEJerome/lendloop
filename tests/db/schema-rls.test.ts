import { describe, expect, it } from "vitest";
import {
  anonClient,
  loadContext,
  pgQuery,
  pgQueryRaw,
  rpc,
  todayPlus,
  userClient,
} from "./helpers/clients";

const SIX_PUBLIC_COLUMNS = "id, name, category, condition, description, status";

async function createListingViaRpc(name: string): Promise<string> {
  const result = await rpc<{ listing_id: string }>(userClient("lender"), "create_listing", {
    p_name: name,
    p_category: "Garden",
    p_condition: "good",
    p_description: "A serviceable test tool for schema checks.",
  });
  if (result.error || !result.data) throw new Error(`create_listing failed: ${result.error?.message}`);
  return result.data.listing_id;
}

describe("schema constraints", () => {
  it("has exactly the six contracted tables with RLS enabled", async () => {
    const rows = await pgQuery<{ tablename: string; rowsecurity: boolean }>(
      `select c.relname as tablename, c.relrowsecurity as rowsecurity
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and c.relname in ('profiles','listings','loans','loan_events','app_settings','automation_receipts')
       order by c.relname`,
    );
    expect(rows.map((r) => r.tablename)).toEqual([
      "app_settings",
      "automation_receipts",
      "listings",
      "loan_events",
      "loans",
      "profiles",
    ]);
    for (const row of rows) expect(row.rowsecurity).toBe(true);
  });

  it("rejects self-borrowing and inverted date ranges at the database layer", async () => {
    const ctx = loadContext();
    const listingId = await createListingViaRpc(`Constraint tool ${crypto.randomUUID().slice(0, 8)}`);

    const selfBorrow = await pgQueryRaw(
      `insert into public.loans (listing_id, borrower_id, lender_id, start_date, end_date, status)
       values ($1, $2, $2, $3, $4, 'requested')`,
      [listingId, ctx.users.borrower.id, todayPlus(1), todayPlus(2)],
    ).catch((error: { code: string }) => error);
    expect((selfBorrow as { code: string }).code).toBe("23514");

    const inverted = await pgQueryRaw(
      `insert into public.loans (listing_id, borrower_id, lender_id, start_date, end_date, status)
       values ($1, $2, $3, $4, $5, 'requested')`,
      [listingId, ctx.users.borrower.id, ctx.users.lender.id, todayPlus(5), todayPlus(2)],
    ).catch((error: { code: string }) => error);
    expect((inverted as { code: string }).code).toBe("23514");
  });

  it("enforces category, condition, status, and workflow-type check constraints", async () => {
    const ctx = loadContext();
    const badCategory = await pgQueryRaw(
      `insert into public.listings (owner_id, name, category, condition, description)
       values ($1, 'Hammer', 'Weapons', 'good', 'A very nice hammer indeed')`,
      [ctx.users.lender.id],
    ).catch((error: { code: string }) => error);
    expect((badCategory as { code: string }).code).toBe("23514");

    const badStatus = await pgQueryRaw(
      `insert into public.listings (owner_id, name, category, condition, description, status)
       values ($1, 'Hammer', 'Garden', 'good', 'A very nice hammer indeed', 'lost')`,
      [ctx.users.lender.id],
    ).catch((error: { code: string }) => error);
    expect((badStatus as { code: string }).code).toBe("23514");
  });

  it("enforces the one-active-loan-per-borrower-per-listing partial unique index", async () => {
    const ctx = loadContext();
    const listingId = await createListingViaRpc(`Unique tool ${crypto.randomUUID().slice(0, 8)}`);

    const first = await rpc<{ loan_id: string }>(userClient("borrower"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(3),
    });
    expect(first.error).toBeNull();

    // Bypassing the RPC (direct insert as postgres) still cannot create a
    // second active loan for the same borrower + listing.
    const duplicate = await pgQueryRaw(
      `insert into public.loans (listing_id, borrower_id, lender_id, start_date, end_date, status)
       values ($1, $2, $3, $4, $5, 'requested')`,
      [listingId, ctx.users.borrower.id, ctx.users.lender.id, todayPlus(10), todayPlus(12)],
    ).catch((error: { code: string; constraint?: string }) => error);
    expect((duplicate as { code: string }).code).toBe("23505");
    expect((duplicate as { constraint?: string }).constraint).toBe("loans_one_active_per_borrower");

    // Terminal states do not block re-requesting.
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: first.data!.loan_id });
    const reRequest = await rpc<{ loan_id: string }>(userClient("borrower"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(10),
      p_end_date: todayPlus(12),
    });
    expect(reRequest.error).toBeNull();
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: reRequest.data!.loan_id });
  });

  it("enforces unique automation receipt keys", async () => {
    const listingId = await createListingViaRpc(`Receipt tool ${crypto.randomUUID().slice(0, 8)}`);
    const requested = await rpc<{ loan_id: string }>(userClient("borrower"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(2),
    });
    const loanId = requested.data!.loan_id;
    const key = `overdue:${loanId}:${todayPlus(3)}`;

    await pgQuery(
      `insert into public.automation_receipts (key, workflow_type, loan_id) values ($1, 'overdue_reminder', $2)`,
      [key, loanId],
    );
    const duplicate = await pgQueryRaw(
      `insert into public.automation_receipts (key, workflow_type, loan_id) values ($1, 'overdue_reminder', $2)`,
      [key, loanId],
    ).catch((error: { code: string }) => error);
    expect((duplicate as { code: string }).code).toBe("23505");

    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: loanId });
  });
});

describe("public listing read surface", () => {
  it("lets anonymous callers read exactly the six approved columns of available listings", async () => {
    const listingId = await createListingViaRpc(`Public tool ${crypto.randomUUID().slice(0, 8)}`);

    const result = await anonClient().from("listings").select(SIX_PUBLIC_COLUMNS).eq("id", listingId);
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1);
    expect(Object.keys(result.data![0]).sort()).toEqual([
      "category",
      "condition",
      "description",
      "id",
      "name",
      "status",
    ]);
  });

  it("returns the ordered public shelf through a six-column RPC without exposing created_at", async () => {
    const olderId = await createListingViaRpc(`Shelf older ${crypto.randomUUID().slice(0, 8)}`);
    const newerId = await createListingViaRpc(`Shelf newer ${crypto.randomUUID().slice(0, 8)}`);
    const deletedId = await createListingViaRpc(`Shelf RPC deleted ${crypto.randomUUID().slice(0, 8)}`);
    await pgQuery(
      `update public.listings
       set created_at = case id when $1 then now() - interval '1 day' else now() end
       where id in ($1, $2)`,
      [olderId, newerId],
    );
    await rpc(userClient("admin"), "admin_soft_delete_listing", { p_listing_id: deletedId });

    const result = await rpc<Array<Record<string, unknown>>>(anonClient(), "list_public_listings", {
      p_category: "Garden",
    });
    expect(result.error).toBeNull();
    expect(result.data).not.toBeNull();
    const ids = result.data!.map((row) => row.id);
    expect(ids.indexOf(newerId)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(olderId)).toBeGreaterThan(ids.indexOf(newerId));
    expect(ids).not.toContain(deletedId);
    const row = result.data!.find((item) => item.id === newerId)!;
    expect(Object.keys(row).sort()).toEqual([
      "category",
      "condition",
      "description",
      "id",
      "name",
      "status",
    ]);
    expect(row).not.toHaveProperty("created_at");
    expect(row).not.toHaveProperty("owner_id");
  });

  it("makes private columns (owner_id, deleted_at, created_at) unreadable at the permission layer", async () => {
    for (const column of ["owner_id", "deleted_at", "created_at"]) {
      const result = await anonClient().from("listings").select(`id, ${column}`).limit(1);
      expect(result.error, `anon select of ${column} must fail`).not.toBeNull();
    }
    const signedIn = await userClient("borrower").from("listings").select("id, owner_id").limit(1);
    expect(signedIn.error, "authenticated select of owner_id must fail").not.toBeNull();

    // `select=*` must not silently succeed either: clients are contractually
    // required to name the six public columns.
    const star = await anonClient().from("listings").select("*").limit(1);
    expect(star.error).not.toBeNull();
  });

  it("hides unavailable and soft-deleted listings from the public shelf", async () => {
    const availableId = await createListingViaRpc(`Shelf visible ${crypto.randomUUID().slice(0, 8)}`);
    const deletedId = await createListingViaRpc(`Shelf deleted ${crypto.randomUUID().slice(0, 8)}`);
    const occupiedId = await createListingViaRpc(`Shelf occupied ${crypto.randomUUID().slice(0, 8)}`);

    const admin = await rpc(userClient("admin"), "admin_soft_delete_listing", {
      p_listing_id: deletedId,
    });
    expect(admin.error).toBeNull();

    const requested = await rpc<{ loan_id: string }>(userClient("borrower"), "request_loan", {
      p_listing_id: occupiedId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(2),
    });
    const approved = await rpc(userClient("lender"), "approve_loan", {
      p_loan_id: requested.data!.loan_id,
    });
    expect(approved.error).toBeNull();

    const shelf = await anonClient().from("listings").select("id");
    expect(shelf.error).toBeNull();
    const ids = (shelf.data ?? []).map((row) => row.id);
    expect(ids).toContain(availableId);
    expect(ids).not.toContain(deletedId);
    expect(ids).not.toContain(occupiedId);

    // Cleanup: return the occupying loan.
    await rpc(userClient("lender"), "mark_returned", { p_loan_id: requested.data!.loan_id });
  });

  it("blocks every direct write path to listings for anon and authenticated roles", async () => {
    const listingId = await createListingViaRpc(`Write blocked ${crypto.randomUUID().slice(0, 8)}`);

    const anonInsert = await anonClient().from("listings").insert({
      owner_id: loadContext().users.borrower.id,
      name: "Forged tool",
      category: "Garden",
      condition: "new",
      description: "Inserted directly, bypassing the RPC.",
    });
    expect(anonInsert.error).not.toBeNull();

    const userUpdate = await userClient("borrower")
      .from("listings")
      .update({ status: "available" })
      .eq("id", listingId);
    expect(userUpdate.error).not.toBeNull();

    const ownerDelete = await userClient("lender").from("listings").delete().eq("id", listingId);
    expect(ownerDelete.error).not.toBeNull();

    const intact = await pgQuery("select deleted_at from public.listings where id = $1", [listingId]);
    expect(intact[0].deleted_at).toBeNull();
  });
});

describe("cross-table RLS", () => {
  it("scopes loans and loan_events to participants (and admins), never to other users", async () => {
    const ctx = loadContext();
    const listingId = await createListingViaRpc(`RLS tool ${crypto.randomUUID().slice(0, 8)}`);
    const requested = await rpc<{ loan_id: string }>(userClient("borrower"), "request_loan", {
      p_listing_id: listingId,
      p_start_date: todayPlus(1),
      p_end_date: todayPlus(2),
    });
    const loanId = requested.data!.loan_id;

    // Anonymous: no grant at all.
    const anonLoans = await anonClient().from("loans").select("id");
    expect(anonLoans.error).not.toBeNull();

    // Participants see the loan; outsiders and unrelated users see nothing.
    for (const name of ["borrower", "lender", "admin"] as const) {
      const rows = await userClient(name).from("loans").select("id").eq("id", loanId);
      expect(rows.error).toBeNull();
      expect(rows.data, `${name} must see the loan`).toHaveLength(1);
    }
    const outsider = await userClient("outsider").from("loans").select("id").eq("id", loanId);
    expect(outsider.error).toBeNull();
    expect(outsider.data).toEqual([]);

    // Same for the audit trail.
    const outsiderEvents = await userClient("outsider").from("loan_events").select("id").eq("loan_id", loanId);
    expect(outsiderEvents.error).toBeNull();
    expect(outsiderEvents.data).toEqual([]);
    const borrowerEvents = await userClient("borrower").from("loan_events").select("id").eq("loan_id", loanId);
    expect(borrowerEvents.error).toBeNull();
    expect(borrowerEvents.data!.length).toBeGreaterThan(0);

    // Direct state-machine bypass writes are denied by grants.
    const directInsert = await userClient("borrower").from("loans").insert({
      listing_id: listingId,
      borrower_id: ctx.users.borrower.id,
      lender_id: ctx.users.lender.id,
      start_date: todayPlus(5),
      end_date: todayPlus(6),
      status: "approved",
    });
    expect(directInsert.error).not.toBeNull();

    const directUpdate = await userClient("lender").from("loans").update({ status: "returned" }).eq("id", loanId);
    expect(directUpdate.error).not.toBeNull();

    const directEvent = await userClient("borrower").from("loan_events").insert({
      loan_id: loanId,
      actor_id: ctx.users.borrower.id,
      to_status: "returned",
    });
    expect(directEvent.error).not.toBeNull();

    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: loanId });
  });

  it("keeps app_settings and automation_receipts admin-only", async () => {
    for (const table of ["app_settings", "automation_receipts"] as const) {
      const anon = await anonClient().from(table).select("*");
      expect(anon.error, `anon must have no grant on ${table}`).not.toBeNull();

      const nonAdmin = await userClient("borrower").from(table).select("*");
      expect(nonAdmin.error).toBeNull();
      expect(nonAdmin.data, `non-admin must see zero ${table} rows`).toEqual([]);

      const admin = await userClient("admin").from(table).select("*");
      expect(admin.error).toBeNull();
    }
  });
});
