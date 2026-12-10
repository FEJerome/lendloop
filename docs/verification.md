# Verification Record

> Current status: the original Clerk/Convex identity/listing and loans baselines through 2026-12-02 are independently **PASS**. At that earlier point, final user role/visual approval was pending and admin UI, n8n, Docker workflows, and tunnels were not yet implemented. Their subsequent original-delivery results are in §11–§16. The separate `supabase-postgres` implementation and its current results begin at §17; no public tunnel is used.

## 1. Repository initialization evidence

- Formal local start: **2026-11-23 10:56:49 Monday**, obtained from the system `date` command.
- Target path was checked before creation and did not exist.
- Independent Git repository initialized on branch `main`.
- The pre-existing Chinese field-notes file was copied into `docs/process/` and compared byte-for-byte with the source before the source was reduced to a migration pointer.
- Git root was verified as `C:/dev/projects/lendloop` on branch `main`; all new files remain untracked because no commit was requested.
- A `python -I` local-link check covered 6 Markdown files in the new repository and found **0 broken relative links**; a second check covered the 3 startup-package Markdown files and also found **0 broken links**.
- Documentation skeleton verification completed at **2026-11-23 11:00:23 Monday**.
- No commit, push, public repository, account registration, or paid service was performed.

## 2. First public homepage — implementation self-check

Completed at **2026-11-23 11:38:29 Monday**.

### Build and HTTP

- `npm run lint` — PASS on the final source.
- `npm run typecheck` — PASS on the final source.
- `npm run build` — PASS; `/`, `/_not-found`, and `/icon.svg` generated as static routes.
- Final development server restarted at `http://127.0.0.1:3000/`; direct curl returned **HTTP 200**, `text/html; charset=utf-8`, 22,665 response bytes.
- Next.js generated a root `AGENTS.md` during development; it remains uncommitted with the rest of the milestone.

### Real browser interaction

- Desktop viewport 1440 × 900 and mobile viewport 390 × 844 were rendered in Chromium through Playwright.
- `All tools` displayed 6 labeled sample listings.
- `Garden` displayed 1 listing; `Kitchen` displayed 0 plus explicit empty-state guidance; mobile `Outdoor` displayed 2.
- The desktop H1 was visually reviewed and corrected from three lines to two.
- Desktop and mobile DOM checks found no horizontal overflow; mobile filter controls remained within the viewport.
- The sign-in control was confirmed disabled and labeled as a later Clerk milestone.
- Browser console returned **0 errors and 0 warnings**.
- Screenshots and the detailed walkthrough are in [the first-homepage evidence pack](evidence/2026-11-23-first-homepage/index.md); copied images were byte-compared with their capture sources.
- Final documentation link check explicitly excluded `node_modules`, `.next`, and `.git`: **8 project Markdown files, 0 broken local links**. An earlier unscoped invocation scanned dependency documentation and was discarded as a checker error, not recorded as a project failure.
- Final port check confirmed `127.0.0.1:3000` listening under PID 20636.

The small Next.js development indicator visible in screenshots is development chrome, not product UI. This milestone is implementation self-review only: independent review and the user's final visual approval remain pending.

## 3. Identity and live-data preparation

At **2026-11-23 13:44:28 Monday**:

- Installed `@clerk/nextjs 7.10.7` and `convex 1.51.0`; Convex CLI reported `1.51.0`.
- Added the six-table Convex schema, Clerk auth provider configuration, and a secret-free `.env.example`.
- Final preparation-source lint and TypeScript checks both passed.
- Next.js 16's installed documentation was checked: the route interception file is now `src/proxy.ts`; it will not replace function-level authorization.
- Convex's official pricing page showed a Free option. After the user enabled the system proxy, Clerk's official pricing page verified the Hobby plan as free, no credit card required, with the first 50,000 monthly retained users included.
- Clerk registration and the Development instance were verified. The existing application was renamed to LendLoop and persisted after reload; the Convex integration reported Enabled.
- Clerk Development keys and the issuer were written directly to `.env.local` without printing their values. The clipboard was cleared, and `git check-ignore` confirmed the file is ignored.
- Convex's official authentication page is open. The user will complete Google/GitHub/email registration or OAuth; no Convex account, project, or deployment has been confirmed yet.

## 4. Live identity and listing milestone

Completed at **2026-11-24 13:39:47 Tuesday**.

- Clerk user registration verified with `userCount: 1`; final browser session includes `__session` and a working `My listings` form.
- `users.ensure` initialized the Convex profile. A real test listing was created through the form and appeared in both public and owner-scoped views.
- `Garden` returned 0 plus empty state; `All tools` returned the test listing.
- Anonymous `ConvexHttpClient` verification returned only `_id`, `name`, `category`, `condition`, `description`, and `status`; no owner or internal timestamp fields.
- Final lint, typecheck, production build, and `npm audit` all passed; audit reports **0 vulnerabilities**.
- Next.js 15.5.29 middleware converts Clerk's same-URL rewrite into request-header continuation, eliminating the observed recursive middleware loop.
- Desktop/mobile screenshots and full evidence: [identity and live listings evidence pack](evidence/2026-11-24-identity-listings/index.md).
- Loans, admin, n8n, tunnels, and reminder workflows remain unimplemented. Independent review and visual approval for the new authenticated UI are pending.

## 5. Requirement verification matrix

| Check | Status | Evidence |
|---|---|---|
| Public listing read excludes owner data | **Self-check PASS** | Anonymous query keys verified; see 2026-11-24 identity evidence |
| Anonymous users cannot call current protected functions (`listings.create` / `listMine`) | **Self-check PASS** | Deterministic and anonymous live checks in the 2026-11-25 baseline evidence |
| Users cannot modify others' listings | Not applicable for current scope | No listing-update mutation exists; owner-scoped read isolation is covered below |
| Users cannot approve requests for others' tools | **PASS — independent loans review** | Deterministic actor/action matrix and real A/B evidence |
| Users cannot view unrelated loans | **PASS — independent loans review** | Participant-scoped queries, exact keys, and third-party tests |
| Non-admin cannot set roles or Trusted Lender | Not run | No admin mutation yet |
| Non-admin cannot change reminder policy | Not run | No admin/reminder mutation yet |
| Valid and invalid date ranges | **PASS — independent loans review** | Full UTC helper, mutation, and immediate browser feedback coverage |
| Every legal and illegal state transition | **PASS — independent loans review** | Table-driven requested/approved/terminal actor/action matrices with unchanged snapshots |
| Listing availability cannot be double-allocated | **PASS — independent loans review** | Mutation-time recheck and sequential double-allocation negative test; no true concurrency stress claim |
| Soft deletion preserves historical loans and events | **PASS — independent loans review** | Deleted cancel/return and audit-event deterministic contracts |
| Request creation and changes trigger notifications | Not run | No workflow yet |
| Both directions reject missing or invalid signatures | Not run | No integration yet |
| Duplicate delivery has no duplicate business effect | Not run | No integration yet |
| Overdue query returns only eligible loans | Not run | No integration yet |
| `daily` and `once` reminder policies | Not run | No integration yet |
| Policy switching does not duplicate same-day reminders | Not run | No integration yet |
| Retry and error workflow visibility | Not run | No workflow yet |
| Clean-terminal setup using README | Not run | Setup instructions pending |
| Exported workflow JSON contains no secrets | Not run | No export yet |
| Desktop and narrow-screen walkthrough | Self-check PASS | 1440 × 900 and 390 × 844; see first-homepage evidence pack |
| User visual review | **PASS — 2026-11-23 13:35:24** | User approved the public homepage visual walkthrough; independent code review remains pending |
| Authenticated UI visual review | **PASS — 2026-11-25 17:27:47** | User approved the identity/listing role walkthrough and visual baseline; UX observations move into the loans interface contract |
| Loans role/visual user review | **Pending** | Independent loans gate is PASS; final user request → approval → return walkthrough remains |

## 6. Evidence rules

- Record actual commands, timestamps, results, and evidence paths.
- A design statement is not a test result.
- A workflow export is not proof that the workflow ran.
- A successful happy path does not replace authorization, replay, failure, or retry tests.
- Failed or skipped checks remain visible until rerun.
- Never clear real user sessions or broad-prefix data during testing or cleanup.

## 7. Verification baseline — 2026-11-25

Status taxonomy: `Not implemented` means the behavior does not exist yet; `Not run` means an existing check has not been executed; `FAIL` means a real check failed; `PASS` always names the evidence and verification role.

The durable, public-safe evidence pack is [2026-11-25 verification baseline](evidence/2026-11-25-verification-baseline/index.md). Raw browser profiles, secrets, mutation copies, and transient output remain outside publication scope.

### Commands

```bash
npm test                         # deterministic contracts; no external services
npm run test:mutations          # twenty isolated red-proof checks with expected failure signatures
npm run verify:live:anonymous   # requires .env.local and a development deployment
npm run verify:browser          # requires the app and a signed-in Chrome CDP endpoint
npm run verify:loans            # real A/B request, decision, two-step return, grouping, and responsive checks
npm run lint
npm run typecheck
npm run build
npm audit
```

`verify:browser` defaults to `http://127.0.0.1:3000` and CDP port 17359. `LENDLOOP_BASE_URL` and `LENDLOOP_CDP_URL` override those endpoints. The browser script never clears cookies or closes the persistent browser. It uses a separate incognito context for anonymous checks, closes only its created pages/context in `finally`, records cleanup failures, and captures both CSS viewport and actual PNG dimensions. Screenshot timeout is 60 seconds.

Optional signed-in fixture controls:

- `LENDLOOP_EXPECT_LISTING_NAME`: expected synthetic owner listing; defaults to `Test Cordless Drill`; `NONE` expects the empty state.
- `LENDLOOP_FORBIDDEN_LISTING_NAME`: another user's synthetic listing that must not appear in `My listings`.
- `LENDLOOP_CREATE_LISTING_NAME`: when explicitly supplied, creates one named synthetic listing through the real form. Normal verification runs do not write data.

### Current baseline matrix

| ID group | Behavior | Deterministic | Live / browser | Red proof | Independent / user gate |
|---|---|---|---|---|---|
| `BASE-ENV-01` | Static checks and production build | **PASS — 25 contracts; lint/typecheck/build/audit** | N/A | N/A | **PASS — focused independent review** |
| `BASE-MW-01..04` | Same-URL continuation, header forwarding, untouched valid rewrites, real session | **PASS — 4 tests** | **PASS — signed-in browser** | **PASS — signature-checked rewrite mutation red** | **PASS — focused independent review** |
| `BASE-ID-01..06` | Profile creation, idempotency, allowlist promotion/demotion, nullable current profile, anonymous protected rejection | **PASS — 7 tests** | **PASS — anonymous current=null; exact protected `error.data`; real A/B sessions** | **PASS — anonymous-create and admin-demotion mutation red** | **PASS — focused independent review** |
| `BASE-PUB-01..04` | Available/non-deleted rows including epoch-zero deletion, exact field whitelist, category filtering | **PASS — 3 tests** | **PASS — two-row anonymous live and browser** | **PASS — owner-leak and epoch-deletion mutation red** | **PASS — focused independent review** |
| `BASE-MINE-01` | Owner-scoped reads | **PASS — 1 test** | **PASS — A excludes B and B excludes A in live `My listings`** | **PASS — signature-checked owner-filter mutation red** | **PASS — focused independent review** |
| `BASE-CREATE-01..05` | Trim, ownership, status, boundaries, enum validation, no partial writes | **PASS — 10 tests** | **PASS — real B form creation plus A/B owner views** | Anonymous-create red; boundary-specific mutations not run | **PASS — focused independent review** |
| `BASE-UI-01..05` | Anonymous/signed-in views, filters, empty state, responsive rendering | N/A | **PASS — 8 browser assertions, 0 console errors** | N/A | **PASS — independent review and user visual approval** |
| `BASE-ROLE-01` | Anonymous discovery, A publish flow, B owner isolation, native invalid-input feedback | N/A | **Executed — real role walkthrough; no new logic defect confirmed** | Corrected invalid attempt produced no write | **PASS — user approved baseline; UX observations move into loans design** |

| `LOAN-REQ/DATE` | Participant-safe request creation, exact view field whitelists, full UTC date validation, and duplicate-active prevention | **PASS — request/date/exact-key/duplicate contracts; 62 total tests** | **PASS — immediate start-change, past/reversed inline errors, duplicate-state label, and same-day request in real A/B run; 23 total assertions** | **PASS — self-request, past-start, participant-overexposure, and duplicate-active mutation red** | **PASS — focused independent re-reviews through duplicate prevention; conflict follow-up re-review in progress** |
| `LOAN-AUTH/STATE` | Participant authorization and complete legal/illegal actor/state/action matrices | **PASS — table-driven requested/approved/returnRequested/terminal contracts with unchanged snapshots** | **PASS — approve/reject/cancel/two-step return in real A/B run** | **PASS — non-lender approval, borrower one-step return, and borrower confirmation mutation red** | **PASS — focused independent re-review (2026-11-25 and 2026-11-27)** |
| `LOAN-TXN/UI` | Atomic allocation, truthful availability restoration, conflict auto-rejection, and audit events | **PASS — deleted/occupied result, UI-message, and conflict/handoff contracts** | **PASS — public unavailable/restored, matching feedback, and 390px role views** | **PASS — double-allocation, missing-event, deleted-restore, false-public-message, requestReturn-restore, and conflict-rule mutation red** | **PASS — focused independent re-review (2026-11-25 and 2026-11-27); conflict follow-up re-review in progress** |
| `LOAN-UX` | Application-shell navigation, Active/History grouping, five-row pagination, global pending signal, and approval conflict warning | N/A (UI state) | **PASS — 23/23 real A/B assertions, 0 console/page/cleanup errors** | N/A | **PASS — focused independent re-reviews; user visual approval pending** |

### Deliberately unresolved

- **Independent review scope**: the identity/listing baseline is independently PASS, including after-green remediation and the nullable current-profile follow-up. The loans gate is also independently PASS: the first review's BLOCKED verdict and four findings remain preserved, and the focused re-review independently reran 52/52 contracts, 14/14 mutation-red checks, build, anonymous/A baselines, and 11/11 real A/B assertions with all findings closed. This does not approve unimplemented admin UI or n8n.
- No listing-update mutation exists; cross-user modification is marked not applicable rather than falsely tested.
- The repository has no commit. Current results prove same-workspace execution, not new-eye reproduction from a committed version.
- No remote CI has been added. Local deterministic checks come first; live credentials are never placed in CI configuration.

## 8. Loans UX remediation — 2026-11-27

Status: the initial remediation and the global-pending / duplicate-prevention follow-ups are independently **PASS**; the conflict auto-rejection follow-up has implementation self-check **PASS** with its independent review pending. Full commands, screenshots, and limitations: [2026-11-27 UX evidence pack](evidence/2026-11-27-loans-ux/index.md).

### Follow-up results (global pending, duplicate prevention, conflict auto-rejection)

- Global pending signal: 19/19 real A/B assertions with banner/nav badge/Review-now; independent reviewer PASS, three verifier hardening fixes applied.
- Duplicate active-request prevention: 58/58 contracts, 18/18 mutation-red, 20/20 real A/B; independent reviewer PASS. Its documentation/ledger findings are resolved by this update.
- Conflict auto-rejection: **61/61 contracts, 20/20 mutation-red, 20/20 real A/B assertions**, lint/typecheck/build/audit PASS. New `LOAN-TXN-10/11` and `LOAN-DATE-11` cover true conflicts, handoff exemption, same-single-day conflicts, and per-loan audit events; `LOAN-TXN-02` now uses a non-conflicting window to keep the double-allocation probe meaningful. Independent review pending.
- Conflict-preview cross-listing fix: **62/62 contracts, 21/21 mutation-red, 21/21 real A/B assertions**. `findConflictingRequests` is shared between the mutation and the preview; `LOAN-DATE-12` and a live Drill/Hammer cross-listing assertion prevent recurrence. Independent focused re-review pending.
- Latest machine-readable results: `test-results/loans/2026-11-27T05-28-09.497Z/result.json`, `test-results/mutations/2026-11-27T05-29-40.364Z-efde4fbb/result.json`.

### Initial remediation results (superseded by the follow-ups above)

- `npm test`: **4 files, 57/57 PASS**. Loan contracts increased from 27 to 32 with `LOAN-AUTH-05`, `LOAN-STATE-05`, `LOAN-STATE-06`, `LOAN-TXN-08`, and `LOAN-TXN-09`; the actor/state/action matrix now covers `requested`, `approved`, `returnRequested`, and all terminal states.
- `npm run test:mutations`: **17/17 RED CONFIRMED** with defect-specific signatures. New proofs: borrower `markReturned` allowed, borrower `confirmReturned` allowed, and `requestReturn` restoring availability.
- `npm run lint`, `npm run typecheck`: **PASS**.
- `npm run build`: **PASS**, run only after precisely stopping the port-3000 LendLoop Next development process. The server was restarted with the full proxy chain and returned HTTP 200 (PID 14764).
- `npm audit`: **0 vulnerabilities**.
- `npm run verify:loans`: **18/18 PASS**, zero console/page/cleanup errors. Evidence: `docs/evidence/2026-11-27-loans-ux/loans-result.json` and eleven screenshots.
- `npm run verify:live:anonymous`: **PASS**, four public rows, exact six-field whitelist, `currentUser: null`, both protected calls rejected with actual `error.data = Not authenticated`.
- `npm run verify:browser`: **7/7 PASS**, zero console/page/cleanup errors, including the new `My workshop` navigation step and anonymous absence of that navigation item.

### New behavior proven

- `requested → approved → returnRequested → returned` with exact borrower/lender audit events; `requestReturn` leaves the listing unavailable.
- Lender one-step `markReturned` from `approved`; borrower calls to `markReturned` and `confirmReturned` reject without partial writes.
- Either participant may cancel from `returnRequested`; availability is restored only for a live, unoccupied listing.
- Real-time pending signal: with A's page left open and **0** pending requests initially, B's submission produced the badge and summary at count 1 without a reload.
- Active/History: Active excludes terminal statuses; History is collapsed by default and paginates five rows at a time with `Showing X of Y` and Load more.
- Wide sidebar and 390px top-tab navigation, with no horizontal overflow in workshop or Browse views.

### Remaining limitations

- History counts include retained 2026-11-25/2026-11-27 acceptance loan records; no broad fixture deletion occurred.
- No simultaneous multi-tab stress or true UTC-midnight wait is claimed.
- Deleted/occupied availability outcomes remain deterministic contracts; no destructive mutation was performed on real fixtures.
- One stale, unresponsive tab on the A CDP browser was closed to restore Playwright attachment; the Chrome process, cookies, sessions, and remaining tab were untouched.
- No commit, push, publication, admin, n8n, or CI work was performed.

## 9. Cross-fixture verification and verifier hardening — 2026-12-02

The 2026-11-28 cross-fixture `verify-loans.mjs` rework finally passes end to end after four verifier structural fixes (Active pagination blind spot in reset, stale-tab DOM race, substring/relative-locator row matching, History pagination for early-created late-decided fixtures). Full commands, the dependency security overrides (`cross-spawn` 8.0.0, `ws` 8.23.1; convex stays 1.51.0; audit back to 0), environment notes, and limitations: [2026-12-02 cross-fixture evidence pack](evidence/2026-12-02-cross-fixture/index.md).

- Final-environment self-check: **62/62 contracts, 21/21 mutation-red, 23/23 real A/B assertions**, 0 console/page/cleanup errors; anonymous and A-baseline PASS; lint/typecheck/build PASS.
- Key new evidence: real cross-listing pending request on `Ab` is excluded from both approval-preview cards; end-of-run Ab rejection verified in both users' paged History; repaired fixture reset proven by a real `fixtureReset=true` cancellation run.
- Independent focused re-review (fresh K3 High background `LendLoop-跨fixture窄复验-02`, separate from implementation): **PASS**, no blocking finding. It independently reran 62/62 contracts, 21/21 mutation-red (log signatures spot-checked, no `No tests found`/environment failures), 23/23 real A/B (`test-results/loans/2026-12-02T03-54-50.104Z/result.json`, History pagination path genuinely exercised), A baseline 7/7, anonymous, lint/typecheck/audit, and the stop-build-restart cycle (final dev HTTP 200). Four non-blocking notes only (document-level reset wait robustness, harmless defensive listingId double-filter, unused conflict computation, and explicit confirmation that approve's availability guard matches the UI). Final user role/visual approval remains the next gate.
- Both 2026-11-28 FAIL runs and both intermediate 2026-12-02 FAIL runs remain preserved in `test-results/loans/`.

## 10. Exploration walkthrough and F2/F5 fixes — 2026-12-02

A zero-context K3 High exploration session (agentId `424da034`) walked the app as a real user: two full lending loops, double-click protection, cross-year/absurd dates, pagination dedup, 390px and keyboard access, slow network. Its report (including a self-reported accidental `Valid Name` listing publication, retained pending user decision) is filed under `test-results/exploration/2026-12-02-k3high/`; five screenshots it flagged as occluded were discarded.

Findings disposition after main-session code review:

- **F2 (long unbroken text overflow) and F5 (no Escape to close the request dialog)** — confirmed defects, fixed: `overflow-wrap:anywhere` on `.tool-copy h3/p`; a document-level Escape listener in `loan-request-form.tsx`. Regression assertions added to `verify-loans.mjs` (anonymous shelf overflow at 1440/390px; Escape closes without submitting).
- **F1 (no date ceiling), F4 (return-pending not counted in the badge), F3 (Clerk localhost redirect), F6 (no rejection notice), expired-pending approval** — semantic/configuration decisions pending the user; recorded in the 2026-12-02 pending-decision list. No unilateral rule changes were made.
- **F7 (slow-network indefinite loading)** — environment-heavy; recorded as a production-notes limitation, not a defect.

Post-fix verification on the final environment (all rerun after the fixes, stop-build-restart included): **62/62 contracts, 21/21 mutation-red, 25/25 real A/B assertions** (`test-results/loans/2026-12-02T09-13-14.749Z/result.json`, zero console/cleanup errors), **7/7 A baseline**, anonymous PASS (5 public rows including `Valid Name`), lint/typecheck/build PASS, audit 0. F2 measured evidence: description 516/516px (desktop) and 285/285px (390px), no page overflow — versus 2405px scroll width and page-level overflow before the fix.

One intermediate run (`2026-12-02T08-59-38.182Z`) passed all 25 assertions but FAILED on two anonymous-context network resource errors (`ERR_PROXY_CONNECTION_FAILED`/`ERR_EMPTY_RESPONSE`); the local Clash proxy on 7897 had dropped and was restarted, and the rerun was fully green. Both records are preserved; this was an environment transient, not a product regression.

Independent focused re-review of the F2/F5 fixes (fresh K3 High `LendLoop-F2F5窄复验`, agentId `3b169ab3`): **PASS**, no blocking finding. It independently reran 62/62 contracts, 21/21 mutation-red (`2026-12-02T09-19-01.429Z-551112ca`), 25/25 real A/B (`2026-12-02T09-19-40.213Z`), 7/7 A baseline, anonymous (5 rows), lint/typecheck/audit, and the stop-build-restart cycle (final dev detached from its session, HTTP 200). Its F2 measurements matched the main session digit-for-digit (516/516, 285/285, no overflow), and its Esc probe was stronger than the regression assertion (filled submittable form → Escape → dialog closed, zero new loans).

Three non-blocking suggestions were applied as single-point fixes afterward (independent-review exemption for small fixes; disclosed for the user's final review):

1. **Escape is now ignored while a submission is in flight** (`submitting` guard) — previously Esc during submit closed the dialog while the mutation continued, silently creating a loan.
2. **Esc regression assertion strengthened** — fills a valid form before Escape and asserts zero Drill rows in My requests Active.
3. **Same-class word-wrap fix extended to workshop loan rows** (`.loan-title-line h3`, `.loan-main p`) — long unbroken listing names could overflow My requests/Incoming lists.

Final user role/visual approval remains the gate before any commit.


## 11. F1 (date ceilings) and F4 (return-pending badge) — 2026-12-03

User-ruled increments: start date ≤ today + 365 days, loan span ≤ 90 days (`convex/lib/loanDates.ts`, product-owned frontend hints + authoritative backend UTC validation); `returnRequested` loans now count toward the lender's actionable badge ("actions" wording).

Post-fix verification on the final environment: **64/64 contracts** (new LOAN-DATE-13/14 with zero-write and boundary-acceptance assertions), **23/23 mutation-red** (new probes `loan-date-ceiling-removed`, `loan-date-span-removed`, signatures spot-checked), **28/28 real A/B assertions** (`test-results/loans/2026-12-03T06-45-39.535Z/result.json`, zero console/cleanup errors), **7/7 A baseline**, anonymous PASS (5 rows), lint/typecheck/build PASS, audit 0. Known environment boundary: the Convex control plane is unreachable without the proxy, so the updated backend function is **not yet pushed**; frontend inline validation is live, backend logic is covered by contracts + mutation probes, and a real-backend rejection rerun is queued after the push.

Independent focused re-review (fresh K3 High `LendLoop-F1F4窄复验`, agentId `ae8cdf33`): **PASS**, no blocking finding. It independently reran 64/64 contracts (LOAN-DATE-13/14 confirmed executed, not skipped), 23/23 mutation-red (`test-results/mutations/2026-12-03T07-01-10.656Z-8978426e`), 28/28 real A/B (`test-results/loans/2026-12-03T07-02-21.393Z/result.json`), 7/7 A baseline, anonymous, lint/typecheck/audit, and the stop-build-restart cycle (final dev HTTP 200). Two non-blocking nits were applied as single-point fixes afterward and re-verified (64/64, lint/typecheck clean): `startMaximum` now reuses `MAX_START_OFFSET_DAYS` instead of a literal 365; the nav badge `aria-label` now reads "pending actions" to match the F4 semantics.

Final user final review remains the gate; the F1 backend push is pending network access to the Convex control plane.

## 12. Clean-clone reproduction — 2026-12-03

Cloned `e3e2207` into an empty directory (`git clone file://...`), then `npm install` (358 packages), copied `.env.example` to `.env.local` with placeholder values only, and ran the deterministic chain: **64/64 contracts, lint clean, typecheck exit 0**. The first `npm run build` FAILED during prerendering: the module-top-level `new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!)` threw `Provided address was not an absolute URL` on placeholder env values. Fixed in `src/components/convex-client-provider.tsx`: production builds fall back to a non-resolvable `.invalid` placeholder URL (static prerender never contacts it; a misconfigured runtime still fails fast), while development throws a descriptive configuration error. Rerun in the same clean clone: **build exit 0**. The earlier failing record is preserved here rather than rewritten. Live browser suites were not part of this check (they require real credentials and signed-in browsers).

## 13. Admin implementation and independent review — 2026-12-03

Admin implemented per `docs/features/admin-contract-draft.md` (+ accepted addenda): `convex/admin.ts` (listLoans/listListings/listUsers/softDeleteListing/setTrustedLender/getSettings/setOverdueReminderMode, all behind `requireAdmin`, explicit field whitelists without clerkUserId), `/admin` UI with an explicit "Admin access required" view for non-admin and anonymous visitors, role-gated nav entry, `tests/contract/admin.test.ts` (9 cases), two new mutation-red probes. `convex/_generated/api.d.ts` was hand-patched (codegen needs control-plane access; regenerates after recovery).

Implementation self-check, then independent focused re-review (fresh K3 High `LendLoop-admin窄复验`, agentId `27d6b19e`): **PASS**, no blocking finding. Independently reran: **73/73 contracts** (admin 9/9 confirmed executed), **25/25 mutation-red** (both new probe signatures exact, only the target case fails each), lint/typecheck/audit clean, stop-build-restart cycle (build exit 0, `/` and `/admin` HTTP 200). Real-browser negative walkthrough over CDP: signed-in non-admin user and anonymous incognito both see "Admin access required" with no data; no write actions clicked. Two non-blocking nits (unpaginated admin collects — already a production scaling note; a transient demotion render nuance) and two design notes accepted without changes.

Pending by contract: real cloud admin A/B and the `Valid Name` soft-delete acceptance require Convex control-plane access (`ADMIN_CLERK_USER_IDS` for a real admin account, function push, codegen regeneration).

## 14. Automation (n8n) implementation — 2026-12-03

Implemented per `docs/features/automation-contract-draft.md` in two legs: the K3 High implementation session was cut off by a 429 five-hour quota limit (16:52, five Convex files already on disk), and the orchestrator completed the remaining artifacts (notification wiring for the three return events, api.d.ts declarations, contract tests, mutation probes, docker-compose, three exported workflows, README setup). Full handoff is logged in `test-results/automation-implementation/final-report.md`.

Deterministic verification (all actually run): **82/82 contracts** (9 new automation cases: signature helper, real endpoint 200/401 states via `t.fetch`, overdue + policy filtering, idempotent receipt with zero second write, daily/once, notification receipt and wire format), **27/27 mutation-red** (`test-results/mutations/2026-12-03T09-16-04.486Z-38548161`, including new signature-removal and idempotency-removal probes with exact failure signatures; the pre-existing `loan-approval-event-removed` probe anchor was repaired after the notification wiring drifted it), lint/typecheck/audit clean, stop-build-restart cycle with final dev HTTP 200. All three exported workflow JSON files parse and contain no secrets.

One test-authoring correction, not an implementation bug: the initial AUTO-OVERDUE-01 assertion expected soft-deleted listings to display "Deleted listing", but soft deletion keeps the row and name (the fallback only covers a missing row); the assertion was corrected to assert deleted listings are still reported.

Pending by contract: the full live loop (notification round trip, overdue daily/once runs, retries + error workflow, replay dedup) requires the Convex control plane, a running n8n, and a tunnel; independent review follows under the new DeepSeek Flash dispatch rule.

Independent review of the automation slice (fresh **DeepSeek Flash** session `LendLoop-n8n复验-DeepSeek`, agentId `553db26a`, first background under the 2026-12-03 dispatch rule, cost cap ¥5 / concurrency 1): **PASS** in the deterministic scope, no blocking finding. It independently reran 82/82 contracts (automation 9/9 confirmed executed), 27/27 mutation-red (`2026-12-03T09-23-50.744Z-a064e66c`, both new probe signatures exact), lint/typecheck/audit, and the stop-build-restart cycle (dev HTTP 200). Report: `test-results/review-2026-12-03-automation/final-report.md`.

Its non-blocking findings were dispositioned as single-point fixes by the orchestrator and re-verified (82/82, 27/27, lint/typecheck/audit clean, build exit 0, dev 200): **M1** — README and contract now document that the Convex backend needs its own env via `npx convex env set` (`.env.local` never reaches Convex functions); **M2** — contract addendum records the `lastReminderAt`-based filter vs receipt-existence semantics (business state stays idempotent); **M3** — the two live-only assumptions (readWriteFile data passthrough, bind-mount writability) are recorded for the first live run. Test hardening: AUTO-HTTP-01 now covers unsigned POST rejection on both receipt endpoints with a zero-receipt assertion; AUTO-RECEIPT-02 now asserts unknown-loan receipts return a deterministic **400** (`unknown-loan`, no retryable 500, zero writes). The notification action fetch has a 15s timeout. Live verification remains pending control-plane access.

## 15. Cloud control-plane unblocked: admin acceptance, F1 backend proof, full regression — 2026-12-07

Network access to the Convex control plane was restored (owner switched to a working Singapore route; CLI authorized via device flow, QQ-mail account as originally registered). All functions were pushed (`npx convex dev --once`, 4.96s) and `npx convex codegen` regenerated the bindings — the earlier hand-patched `api.d.ts` matched the official output except the `http` module (now added).

- **Real cloud admin acceptance — PASS** (`test-results/admin-cloud-2026-12-07/`): `ADMIN_CLERK_USER_IDS` set to user A; after a home-page reload the allowlist promoted A; `/admin` renders all four sections; the designated `Valid Name` listing was soft-deleted (row shows the idempotent Disabled/Deleted state, no second button), the anonymous public shelf no longer shows it while `Walkthrough A Hammer` remains. Evidence: 3 screenshots + result.json.
- **F1 real backend rejection — PASS** (`test-results/f1-backend-2026-12-07/`): using B's real Clerk session token against the deployed mutation (bypassing all frontend validation), `loans.request` rejected start > today+365d with "Start date cannot be more than one year from today." and span > 90d with "Loan period cannot exceed 90 days."; the 365-day same-day boundary was accepted by the real backend (the created loan was cleaned up by the subsequent suite reset).
- **Full A/B regression on the deployed code — 28/28 PASS** (`test-results/loans/2026-12-07T03-01-48.516Z/result.json`, zero console/cleanup errors, `fixtureReset=true`).
- n8n live enablement: docker-compose service up, cloudflared quick tunnel established, both backend automation env values set via `npx convex env set`, three workflows imported via CLI and activated. Live workflow verification is in progress in a dedicated on-site project session; a webhook response-hang issue is being diagnosed and will be recorded with its resolution.

## 16. n8n full live loop — 2026-12-07

Executed in a dedicated on-site project session with orchestrator supervision; full report and evidence in `test-results/n8n-live-2026-12-07/`.

Root causes fixed: n8n 1.74.3 has no `append` operation on readWriteFile (silent empty item stream → downstream receipt/Respond never ran, webhook hung); non-default `responseCode` must live in `options`; replay dedup now uses a signed `GET /automation/notification-receipt?eventId=` existence precheck (first: log + receipt; replay: skip log, receipt `inserted:false`), preserving the log-then-receipt order.

DoD §3/§4 all PASS with real evidence: B request → A approve produced requested/approved mock log lines and two `notify:{eventId}` receipts; a fresh-event replay showed `exists:false/log 1/inserted:true` then `exists:true/log 0/inserted:false` with constant receipt count; wrong-signature and stale-timestamp requests returned 401; an overdue Drill loan produced one reminder + receipt + `lastReminderAt`, same-day daily rerun and once mode both produced zero effects; a forced receipt 404 showed exactly three Convex attempts and the Error Handler wrote errors.log; all failure configurations were restored. Deterministic baseline after the changes: **83/83 contracts** (automation 10/10), typecheck/lint clean. A Vitest runner failure during the session was root-caused to a lowercase-drive-letter cwd on Windows (fixed by launching from `C:\`), and a one-time internal mutation used to fabricate the overdue sample was deleted and re-pushed — no test entry points remain in source or deployment.

Independent DeepSeek Flash re-review (agentId `af7381a7`, report `test-results/review-2026-12-07-n8n-live/final-report.md`): **PASS**, no blocking finding. It independently reran 83/83 contracts (automation 10/10 unskipped), 27/27 mutation-red, lint/typecheck, and audit (production 0; one pre-existing dev-only low); verified the evidence against the raw n8n SQLite executions rather than trusting the on-site report (execution 18 full chain, 19 replay without the log node, 24 full, 25/26 filter-only, 28 error, 29 Error Handler); confirmed live workflow parameters match the repository JSON and all three are active; and ran its own signed probe (first log+receipt, replay no-op, wrong signature 401, exactly one receipt). Non-blocking observations dispositioned: the diagnostic probe-min workflow was deactivated; the overdue 06:00 UTC natural trigger has not yet occurred (schedule is active; CLI-driven verification accepted); signature covers the body only (read-only endpoint, accepted low risk); dev-only audit low retained.

## 17. Supabase automation static/unit slice — 2026-12-10

On the `supabase-postgres` branch, commit `d7527bf` adds HMAC route handlers, canonical notification payloads, recoverable dispatch, service-role-only automation access, and updated n8n workflow exports. This is a new implementation slice, not a modification of the original Clerk/Convex verification above.

Implementation self-check and a fresh zero-context K3 High independent re-review both passed with zero blocking findings: **36/36 automation tests, 119/119 complete unit/contract tests, lint PASS, and typecheck PASS** after installing the demo package's already-declared dependencies. The integration session repeated **119/119 tests, lint, and typecheck** after fast-forwarding the reviewed commit into `supabase-postgres`.

Full scope, non-blocking observations, and the clean-setup prerequisite are preserved in the [Supabase automation evidence pack](evidence/2026-12-10-supabase-automation/index.md). **Live PostgreSQL RPC and n8n execution are not yet claimed**; replay, stale signatures, outage recovery, retry counts, and restoration remain pending integrated verification.

## 18. Supabase database and live application adapter — 2026-12-10

The database implementation (`071d410` / `ffca048` / `619a456`) passed a fresh zero-context K3 High review: eight migrations rebuilt successfully, **83/83 original contracts, 46/46 real PostgreSQL tests, 5/5 defect probes**, post-restoration **46/46**, lint and typecheck. Five synthetic GoTrue users with real JWTs exercised RLS/RPC through PostgREST, including a real concurrent approval probe.

That review prevented a false integration claim by proving that the original automation client calls failed with `PGRST202`. `be25fba` aligns all five RPC names, parameters, and result mappings and adds live application/database tests. A second zero-context K3 High review returned **PASS**: **123/123 unit contracts, 40/40 automation tests, 49/49 real database/adapter tests, 5/5 defect probes**, post-restoration **49/49**, lint and typecheck, with no `PGRST202` anywhere in the five real calls.

`15aec78` then isolated old synthetic notification events so repeated runs cannot crowd out the pending-recovery fixtures; the real suite passed **49/49 twice consecutively**. Full details and non-blocking boundaries are in the [database and adapter evidence pack](evidence/2026-12-10-supabase-database/index.md). **This verifies PostgreSQL and the application adapter, not yet the complete n8n workflow loop or the frontend's production dispatch wiring.**

## 19. Supabase frontend, browser, and admin — 2026-12-10

The complete Next.js integration (`42dc51c`) received a zero-context DeepSeek Flash review: **92/92 unit contracts, 18/18 frontend mutation-red probes, 50/50 real database tests, 5/5 database probes**, lint/typecheck/build, anonymous live negatives, and **28/28 real two-user A/B assertions**. The review confirmed real session boundaries, public field safety, participant/admin isolation, production notification fan-out, and the original UX behaviors.

That review blocked on two presentation/repeatability issues rather than a security defect: admin was squeezed into the navigation column with mobile table overflow, and the browser verifier assumed `Garden` was empty. The remediation (`6951527`) adds an admin-only full-width frame, contained table scrolling, and data-state-aware category verification. A second zero-context DeepSeek Flash review returned **PASS, zero blocking findings**: desktop main **1180px**, mobile document **373px within 390px**, table scrolling contained at **341/600px**, and three consecutive browser baseline runs passed without inventing an empty-state result.

Full evidence and retained non-blocking observations are in the [frontend and admin evidence pack](evidence/2026-12-10-supabase-frontend/index.md). Complete n8n workflow evidence is recorded separately.

## 20. Supabase n8n live loop — 2026-12-10

The local production path produced real `requested` / `approved` / `returned` mock notifications and their three deterministic receipts. A replay returned 200 without another log effect; wrong signatures and a one-hour-old timestamp returned 401. A real overdue loan produced one reminder and receipt, with zero effects on a same-day `daily` rerun and in `once` mode.

A request committed while n8n was stopped was later recovered by the pending sweep and received exactly one notification receipt. Production-mode HTTP 500 injection produced two groups of exactly three attempts two seconds apart, with visible Error Handler records. The temporary fault endpoint was removed, the valid service configuration and daily schedule were restored, restored runs produced real receipts, and synthetic loans were returned/cancelled through the state machine.

The local container/network failures remain documented rather than rewritten as successes. The independent reviewer identified aggregated-log duplication after receipt failure and stale `.next` artifacts from the fault route. Both were remediated: deterministic per-event/per-day mock files now overwrite instead of appending, and the generated cache and empty route directory were removed. Raw n8n history confirms one failed execution (64); an independent forced rewrite (69) and the restored execution (65) each left one deterministic log line, with the restored run producing one receipt. After the final fault run, the full `.next` directory was cleared again; a dev restart and typecheck passed with zero retry-route artifacts. The suite is now **94/94**, with **18/18** frontend defect probes and lint passing. Full evidence and the execution-id clarification are in the [Supabase n8n live evidence pack](evidence/2026-12-10-supabase-n8n-live/index.md). **Final focused zero-context re-review remains pending.**

## 21. Supabase clean-clone reproduction — 2026-12-10

A new `file://` clone of `supabase-postgres` at `05eea04` was created in an empty directory with no previous dependencies or generated artifacts. After root and demo installs, it independently passed **94/94 application tests, 18/18 frontend mutation-red probes, lint, typecheck, and the Next.js production build**. Against the shared local Supabase stack, it also passed **50/50 real database tests, 5/5 defect probes, and 50/50 again after restoration**. Details are in the [clean-clone evidence pack](evidence/2026-12-10-supabase-clean-clone/index.md).

## 22. Supabase acceptance matrix and final owner gate — 2026-12-10

The [Supabase acceptance matrix](evidence/2026-12-10-supabase-acceptance-matrix/index.md) maps every required product area to its implementation and independent/runtime evidence: public/auth/listings, the complete loan state machine, admin, RLS/RPC, migrations, immediate and recovery notifications, overdue policies, signatures/replay, retries, deterministic effects, responsive UX, and clean-clone reproduction.

The final zero-context version-candidate review returned **GO** with zero remaining blocking findings, and the owner subsequently completed the desktop/mobile visual walkthrough and replied **“视觉通过”**. Within the original take-home and approved alternative-backend scope, the branch is ready for push and portfolio presentation. Hosted production operations, real users, natural 06:00 UTC observation, and the optional partner-feed increment remain outside the claim.
