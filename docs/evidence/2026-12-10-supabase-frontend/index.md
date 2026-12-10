# Supabase Frontend, Browser, and Admin Verification — 2026-12-10

## Integrated application

- Integration commit: `42dc51c`.
- Stack: Next.js, TypeScript, Supabase Auth, PostgreSQL RLS/RPC, and the existing n8n automation slice.
- Clerk, Convex, and their runtime providers were removed only on `supabase-postgres`; the original `main` implementation is unchanged.
- Browser and server business paths use real user sessions. The service-role key remains confined to HMAC-verified automation handlers and the local admin bootstrap script.
- Production loan mutations dispatch the primary notification and every approval auto-rejection. Notification failure leaves a recoverable committed event.

## Independent full-application review

A fresh zero-context DeepSeek Flash review independently ran:

- unit/contract suite: **92/92 PASS**;
- frontend mutation-red probes: **18/18 RED CONFIRMED**;
- real database suite: **50/50 PASS**;
- database defect probes: **5/5 PASS**, followed by **50/50** again;
- lint, TypeScript, and production build: PASS;
- anonymous live read/write negatives: PASS;
- real two-user browser A/B: **28/28 PASS**, zero console/cleanup errors.

The reviewer confirmed RLS/RPC boundaries, user-scoped sessions, no service-role browser exposure, six-column newest-first public listings, participant/admin isolation, durable notification mapping, polling fallback, and F1/F2/F4/F5 behavior.

Admin browser checks used a synthetic admin and non-admin in isolated contexts. The reviewer created and soft-deleted only a self-created synthetic listing; the standard Drill/Ab fixtures and historical records remained. Non-admin and anonymous admin calls were rejected.

## Blocking findings and remediation

### Admin layout and mobile overflow

The full review found that the admin main region was placed in the 200px navigation column and that tables overflowed the 390px page. The same underlying layout issue existed in the original implementation, but it still failed this branch's acceptance contract.

The remediation uses an admin-only full-width frame and a scroll container around each admin table. It does not alter the main application's two-column navigation.

An independent focused DeepSeek Flash re-review returned **PASS, zero blocking findings**, with real measurements:

- desktop: main width **1180px**, document width **1423px** within the 1440px viewport;
- mobile: document width **373px** within the 390px viewport;
- mobile table regions: **341px client width / 600px scroll width**, with horizontal scrolling confined to the containers;
- operation buttons remained reachable after scrolling;
- non-admin denial and the ordinary home page showed no horizontal regression.

Evidence: `test-results/review-admin-2026-12-10T06-06-44.857Z/` and `test-results/admin-layout-fix-2026-12-10/`.

### Repeatable browser baseline

The original browser verifier assumed `Garden` was always empty. After real database fixtures accumulated, the product correctly returned tools but the verifier failed.

The verifier now checks each category's returned category values, asserts the empty state only for a genuinely empty category, and explicitly records when empty-state verification is not applicable. The focused reviewer ran it **three times consecutively** with zero console errors. This does not manufacture an empty-state pass when every category is populated.

The remediation commit is `6951527`.

## Final static and live matrix after remediation

- unit/contract suite: **92/92 PASS**;
- mutation-red probes: **18/18 RED CONFIRMED**;
- real database suite: **50/50 PASS**;
- database defect probes: **5/5 PASS**;
- lint and TypeScript: PASS;
- browser baseline: PASS, with explicit empty-state applicability;
- full two-user A/B: **28/28 PASS**;
- admin desktop/mobile layout: PASS.

## Non-blocking observations retained

- Automation GET requests sign the empty body, not the query string. These are read-only endpoints; query-string integrity remains a hardening candidate rather than a claimed feature.
- Admin query-error presentation can be improved rather than leaving an empty section.
- Mobile admin tables use horizontal scrolling without a visual scroll hint.
- Browser empty-state rendering is covered by clean-fixture runs and code review, but is not falsely asserted when every category has tools.
- Complete n8n workflow verification is recorded separately; this frontend review did not treat a listening n8n port as proof of delivery.
