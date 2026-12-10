import { describe, expect, it } from "vitest";
import {
  loadContext,
  pgQuery,
  rpc,
  todayPlus,
  userClient,
} from "../db/helpers/clients";

/**
 * Defect probes (mutation-red equivalent). Each probe:
 *   1. proves the security assertion currently holds;
 *   2. applies a deliberate defect to the live database (opened RLS policy,
 *      removed RPC authorization check, extra grant, dropped backstop index);
 *   3. proves the assertion now FAILS — i.e. the test can catch the defect;
 *   4. restores the exact original definition (captured before mutation);
 *   5. proves the assertion holds again.
 *
 * A probe fails loudly if a defect goes undetected OR if restoration fails.
 * Never run against anything but a disposable local stack.
 */

async function getFunctionDef(signature: string): Promise<string> {
  const rows = await pgQuery<{ def: string }>(
    "select pg_get_functiondef($1::regprocedure) as def",
    [signature],
  );
  return rows[0].def;
}

type PolicySnapshot = {
  policyname: string;
  cmd: string;
  roles: string[];
  qual: string | null;
  with_check: string | null;
};

async function capturePolicy(table: string, policy: string): Promise<PolicySnapshot> {
  const rows = await pgQuery<PolicySnapshot>(
    `select policyname, cmd, roles, qual, with_check
     from pg_policies where schemaname = 'public' and tablename = $1 and policyname = $2`,
    [table, policy],
  );
  if (rows.length !== 1) throw new Error(`policy ${policy} on ${table} not found`);
  return rows[0];
}

function recreatePolicy(table: string, snapshot: PolicySnapshot): string {
  // pg_policies.roles is regrole[]; node-pg may hand it back as a JS array or
  // as the raw "{a,b}" text depending on type parsers.
  const roles = Array.isArray(snapshot.roles)
    ? snapshot.roles
    : String(snapshot.roles).replace(/^\{|\}$/g, "").split(",").filter(Boolean);
  let sql = `create policy ${snapshot.policyname} on public.${table} for ${snapshot.cmd} to ${roles.join(", ")}`;
  if (snapshot.qual) sql += ` using (${snapshot.qual})`;
  if (snapshot.with_check) sql += ` with check (${snapshot.with_check})`;
  return sql;
}

async function reloadPostgrestSchema(): Promise<void> {
  await pgQuery("select pg_notify('pgrst', 'reload schema')");
  await new Promise((resolve) => setTimeout(resolve, 300));
}

async function createListing(): Promise<string> {
  const result = await rpc<{ listing_id: string }>(userClient("lender"), "create_listing", {
    p_name: `Probe tool ${crypto.randomUUID().slice(0, 8)}`,
    p_category: "Garden",
    p_condition: "good",
    p_description: "A tool for defect probe fixtures.",
  });
  if (result.error || !result.data) throw new Error(`create_listing failed: ${result.error?.message}`);
  return result.data.listing_id;
}

async function requestLoan(listingId: string, borrower: "borrower" | "borrower2" = "borrower") {
  return rpc<{ loan_id: string }>(userClient(borrower), "request_loan", {
    p_listing_id: listingId,
    p_start_date: todayPlus(1),
    p_end_date: todayPlus(2),
  });
}

describe("defect probes", () => {
  it("P1: opening the loans RLS policy makes cross-user loans readable (and the test catches it)", async () => {
    const listingId = await createListing();
    const requested = await requestLoan(listingId);
    const loanId = requested.data!.loan_id;

    const outsiderSees = async () => {
      const rows = await userClient("outsider").from("loans").select("id").eq("id", loanId);
      if (rows.error) throw new Error(`unexpected select error: ${rows.error.message}`);
      return rows.data!.length;
    };

    expect(await outsiderSees(), "baseline: outsider must not see the loan").toBe(0);

    const snapshot = await capturePolicy("loans", "loans_participant_read");
    try {
      await pgQuery("drop policy loans_participant_read on public.loans");
      await pgQuery(
        "create policy loans_participant_read on public.loans for select to authenticated using (true)",
      );

      const visibleWithDefect = await outsiderSees();
      expect(
        visibleWithDefect,
        "defect must be detectable: opened policy leaks the loan to outsiders",
      ).toBe(1);
    } finally {
      await pgQuery("drop policy loans_participant_read on public.loans");
      await pgQuery(recreatePolicy("loans", snapshot));
      await reloadPostgrestSchema();
    }

    expect(await outsiderSees(), "restored policy must hide the loan again").toBe(0);
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: loanId });
  });

  it("P2: removing the lender check from approve_loan allows non-owner approval (and the test catches it)", async () => {
    const listingId = await createListing();
    const requested = await requestLoan(listingId);
    const loanId = requested.data!.loan_id;

    // Baseline: the borrower cannot approve their own request.
    const baseline = await rpc(userClient("borrower"), "approve_loan", { p_loan_id: loanId });
    expect(baseline.error?.message).toContain("Only the listing owner can approve this loan");

    const original = await getFunctionDef("public.approve_loan(uuid)");
    const marker = "Only the listing owner can approve this loan";
    expect(original).toContain(marker);
    const mutated = original.replace(
      /if v_loan\.lender_id <> v_uid then\s*raise exception 'Only the listing owner can approve this loan'[^;]*;\s*end if;/,
      "-- defect probe: lender check removed",
    );
    expect(mutated).not.toBe(original);

    try {
      await pgQuery(mutated);
      const withDefect = await rpc(userClient("borrower"), "approve_loan", { p_loan_id: loanId });
      expect(
        withDefect.error,
        "defect must be detectable: borrower approved their own request",
      ).toBeNull();
      const status = await pgQuery<{ status: string }>("select status from public.loans where id = $1", [
        loanId,
      ]);
      expect(status[0].status).toBe("approved");
    } finally {
      await pgQuery(original);
      await reloadPostgrestSchema();
    }

    // Cleanup + restore verification.
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: loanId });
    const second = await requestLoan(listingId, "borrower2");
    const afterRestore = await rpc(userClient("borrower2"), "approve_loan", {
      p_loan_id: second.data!.loan_id,
    });
    expect(afterRestore.error?.message).toContain("Only the listing owner can approve this loan");
    await rpc(userClient("borrower2"), "cancel_loan", { p_loan_id: second.data!.loan_id });
  });

  it("P3: granting profile self-update enables role self-escalation (and the test catches it)", async () => {
    const ctx = loadContext();
    const borrowerId = ctx.users.borrower.id;

    const tryEscalate = async () =>
      userClient("borrower").from("profiles").update({ role: "admin" }).eq("id", borrowerId);

    expect((await tryEscalate()).error, "baseline: self-escalation must be denied").not.toBeNull();

    try {
      await pgQuery("grant update on public.profiles to authenticated");
      await pgQuery(
        `create policy profiles_probe_self_update on public.profiles
         for update to authenticated using (id = auth.uid()) with check (id = auth.uid())`,
      );

      const withDefect = await tryEscalate();
      expect(withDefect.error, "defect must be detectable: self-escalation succeeded").toBeNull();
      const role = await pgQuery<{ role: string }>("select role from public.profiles where id = $1", [
        borrowerId,
      ]);
      expect(role[0].role).toBe("admin");

      const asNewAdmin = await rpc(userClient("borrower"), "admin_list_users");
      expect(asNewAdmin.error, "escalated role must be functionally usable under the defect").toBeNull();
    } finally {
      await pgQuery("update public.profiles set role = 'user' where id = $1", [borrowerId]);
      await pgQuery("drop policy if exists profiles_probe_self_update on public.profiles");
      await pgQuery("revoke update on public.profiles from authenticated");
      await reloadPostgrestSchema();
    }

    expect((await tryEscalate()).error, "restored grants must deny self-escalation").not.toBeNull();
    const stillUser = await rpc(userClient("borrower"), "admin_list_users");
    expect(stillUser.error?.message).toContain("Admin access required");
  });

  it("P4: without the RPC duplicate check the unique index still blocks; without both, duplicates appear", async () => {
    const ctx = loadContext();
    const listingId = await createListing();
    const first = await requestLoan(listingId);
    const firstLoanId = first.data!.loan_id;

    // Baseline: the RPC-level check rejects the duplicate.
    const baseline = await requestLoan(listingId);
    expect(baseline.error?.message).toContain("already have an active request or loan");

    const original = await getFunctionDef("public.request_loan(uuid, date, date)");
    const marker = "You already have an active request or loan for this listing";
    expect(original).toContain(marker);
    const mutated = original.replace(
      /if exists \(\s*select 1 from public\.loans l\s*where l\.listing_id = p_listing_id\s*and l\.borrower_id = v_uid\s*and l\.status in \('requested', 'approved', 'returnRequested'\)\s*\) then\s*raise exception 'You already have an active request or loan for this listing[^']*';\s*end if;/,
      "-- defect probe: duplicate-active check removed",
    );
    expect(mutated).not.toBe(original);

    try {
      // Defect A: function check gone, partial unique index intact.
      await pgQuery(mutated);
      const backstop = await requestLoan(listingId);
      expect(
        backstop.error,
        "the partial unique index must still reject the duplicate",
      ).not.toBeNull();
      expect(backstop.error!.message).toMatch(/loans_one_active_per_borrower|duplicate key/);

      // Defect B: index dropped too — now duplicates really appear.
      await pgQuery("drop index public.loans_one_active_per_borrower");
      const duplicated = await requestLoan(listingId);
      expect(
        duplicated.error,
        "defect must be detectable: a second active loan was created",
      ).toBeNull();

      const activeCount = await pgQuery<{ count: string }>(
        `select count(*)::text as count from public.loans
         where listing_id = $1 and borrower_id = $2 and status in ('requested','approved','returnRequested')`,
        [listingId, ctx.users.borrower.id],
      );
      expect(activeCount[0].count).toBe("2");
    } finally {
      // Remove all duplicates (audit events first: FK order), recreate the
      // backstop, restore the function.
      await pgQuery(
        `delete from public.loan_events where loan_id in (
           select id from public.loans where listing_id = $1 and borrower_id = $2 and id <> $3)`,
        [listingId, ctx.users.borrower.id, firstLoanId],
      );
      await pgQuery(
        `delete from public.loans where listing_id = $1 and borrower_id = $2 and id <> $3`,
        [listingId, ctx.users.borrower.id, firstLoanId],
      );
      await pgQuery(
        `create unique index if not exists loans_one_active_per_borrower
         on public.loans (listing_id, borrower_id)
         where status in ('requested', 'approved', 'returnRequested')`,
      );
      await pgQuery(original);
      await reloadPostgrestSchema();
    }

    const afterRestore = await requestLoan(listingId);
    expect(afterRestore.error?.message).toContain("already have an active request or loan");
    await rpc(userClient("borrower"), "cancel_loan", { p_loan_id: firstLoanId });
  });

  it("P5: granting automation RPCs to authenticated leaks the overdue digest (and the test catches it)", async () => {
    const borrowerDigest = async () => rpc(userClient("borrower"), "overdue_digest");

    expect((await borrowerDigest()).error, "baseline: users must not call overdue_digest").not.toBeNull();

    try {
      await pgQuery("grant execute on function public.overdue_digest() to authenticated");
      const withDefect = await borrowerDigest();
      expect(
        withDefect.error,
        "defect must be detectable: authenticated caller reached the service-role digest",
      ).toBeNull();
    } finally {
      await pgQuery("revoke execute on function public.overdue_digest() from authenticated");
      await reloadPostgrestSchema();
    }

    expect((await borrowerDigest()).error, "restored grants must deny the digest again").not.toBeNull();
  });
});
