import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./helpers/env";
import {
  TEST_USER_NAMES,
  TEST_USER_PASSWORD,
  testDisplayName,
  testEmail,
  writeContext,
  pgQuery,
  type TestContext,
  type TestUser,
} from "./helpers/clients";

/**
 * Prepares a real test context against the running local Supabase stack:
 * - verifies the stack is reachable;
 * - creates five synthetic users through the GoTrue admin API (email_confirm,
 *   no email sent) or reuses them across runs;
 * - obtains a real GoTrue-issued JWT for each via signInWithPassword;
 * - asserts the auth trigger created each profile row;
 * - promotes the `admin` fixture to role=admin (the bootstrap script's promote
 *   path is covered separately in admin.test.ts).
 *
 * The context (ids + tokens) is written to node_modules/.cache so every
 * worker process reuses the same five sign-ins per run.
 */
export default async function globalSetup() {
  const env = getSupabaseEnv();

  let health: Response;
  try {
    health = await fetch(`${env.url}/rest/v1/`, { headers: { apikey: env.anonKey } });
  } catch (cause) {
    throw new Error(
      "Local Supabase stack is not reachable. Run `supabase start` (and " +
        "`supabase db reset` for a clean rebuild) before `npm run test:db`.",
      { cause: cause as Error },
    );
  }
  if (!health.ok && health.status !== 404) {
    throw new Error(`Local Supabase stack answered with HTTP ${health.status}; expected a running stack.`);
  }

  const service = createClient(env.url, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const anon = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const users = {} as TestContext["users"];

  for (const name of TEST_USER_NAMES) {
    const email = testEmail(name);
    const displayName = testDisplayName(name);

    let session = (await anon.auth.signInWithPassword({ email, password: TEST_USER_PASSWORD })).data
      .session;

    if (!session) {
      const created = await service.auth.admin.createUser({
        email,
        password: TEST_USER_PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      });
      if (created.error) {
        throw new Error(`Failed to create test user ${email}: ${created.error.message}`);
      }
      const signedIn = await anon.auth.signInWithPassword({ email, password: TEST_USER_PASSWORD });
      if (signedIn.error || !signedIn.data.session) {
        throw new Error(`Failed to sign in test user ${email}: ${signedIn.error?.message}`);
      }
      session = signedIn.data.session;
    }

    users[name] = {
      name,
      id: session.user.id,
      email,
      displayName,
      accessToken: session.access_token,
    } satisfies TestUser;
  }

  // The auth trigger must have created all five profiles synchronously.
  const profiles = await pgQuery<{ id: string; role: string; display_name: string }>(
    "select id, role, display_name from public.profiles where id = any($1::uuid[])",
    [Object.values(users).map((u) => u.id)],
  );
  if (profiles.length !== TEST_USER_NAMES.length) {
    throw new Error(
      `Auth trigger check failed: expected ${TEST_USER_NAMES.length} profiles, found ${profiles.length}.`,
    );
  }
  for (const profile of profiles) {
    if (profile.role !== "user") {
      // The admin fixture is re-promoted below; a leftover admin role from a
      // previous run is fine, anything else indicates drift the tests reset.
      if (profile.id !== users.admin.id) {
        throw new Error(`Unexpected non-user role on profile ${profile.id}: ${profile.role}`);
      }
    }
  }

  // Admin fixture promotion (idempotent).
  await pgQuery("update public.profiles set role = 'admin' where id = $1", [users.admin.id]);

  // Keep the disposable suite deterministic across repeated runs. Other test
  // cases create loan events without delivering notifications; receipt those
  // old synthetic events so they cannot crowd out the events aged by the
  // pending-recovery tests. This runs only against the configured local test
  // stack and never deletes loans, events, users, or prior audit evidence.
  await pgQuery(
    `insert into public.automation_receipts (key, workflow_type, loan_id, result)
     select 'notify:' || id::text, 'request_notification', loan_id,
            'local-test-suite-pending-cleanup'
     from public.loan_events
     on conflict (key) do nothing`,
  );

  writeContext({ users });
  console.log(`[db-tests] context ready: ${TEST_USER_NAMES.length} users with real GoTrue JWTs`);
}
