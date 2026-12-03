# Verification baseline evidence — 2026-11-25

> Status: **verification baseline COMPLETE**. Scoped independent technical review passed, and the user approved the identity/listing role walkthrough and visual baseline on 2026-11-25 at 17:27 local time. The three UX observations will be addressed in the loans interface contract. Loans are now in design, not yet implemented.
> Updated at 2026-11-25 17:27:47 Wednesday using the system `date` command.
> Scope: existing identity and listing behavior only. Loans, admin UI, and n8n are not implemented.

## Public verification assets

- `tests/contract/`: deterministic user, listing, privacy, ownership, and middleware contracts.
- `scripts/verify-mutations.mjs`: six isolated mutation checks with expected failure signatures; never modifies the source tree under test.
- `scripts/verify-live-anonymous.mjs`: anonymous checks against the configured Convex development deployment, including exact authentication-error semantics.
- `scripts/verify-browser.mjs`: anonymous and signed-in browser smoke over CDP, with cleanup and viewport/image metadata.
- `docs/verification.md`: requirement status and remaining gaps.

## Deterministic checks

Commands:

```bash
npm test
npm run test:mutations
npm run lint
npm run typecheck
npm run build
npm audit
```

Current post-remediation result:

- 3 test files, **25 tests passed**.
- Lint and TypeScript checks passed.
- Production build passed with the development server stopped; the server was then restarted with its required proxy chain and returned HTTP 200.
- `npm audit` reported **0 vulnerabilities**.
- The mutation harness confirmed all six targeted failures and required a defect-specific assertion signature in each log. Raw local output remains under ignored `test-results/mutations/`; the durable sanitized summary is below.

| Injected defect | Required red result | Observed failure signature |
|---|---|---|
| Public response adds `ownerId` | `BASE-PUB-01/02` fails | `Public response fields drifted` |
| Anonymous create bypasses identity | `BASE-ID-04` fails | `Anonymous listing creation unexpectedly succeeded` |
| Owner filter is removed | `BASE-MINE-01` fails | `Owner-scoped query leaked another owner's listing` |
| Same-URL rewrite protection is inverted | `BASE-MW-01/02` fails | `Same-URL rewrite header was not removed` |
| Existing admin survives allowlist removal | `BASE-ID-05` fails | `Admin role was not demoted after allowlist removal` |
| Epoch-zero deletion is treated as live | `BASE-PUB-04` fails | `Epoch-zero soft-deleted listing became public` |

The unmodified source was rerun after the mutation checks: all 24 tests remained green. A nonzero exit without the expected signature is now reported as `INVALID RED`, not accepted as mutation proof.

## Independent A follow-up

The original independent review was `BLOCKED` because A's CDP endpoint was unavailable; it did not mark any A browser assertion as passed. Its report-file Write was denied by the background worktree guard, so no independent report file is claimed. The sanitized findings were delivered to the implementation orchestrator and are addressed below.

After the original signed-in profile and CDP endpoint were restored, a fresh independent follow-up session ran only the original read-only A command:

```bash
LENDLOOP_CDP_URL=http://127.0.0.1:17359 \
LENDLOOP_FORBIDDEN_LISTING_NAME='Test B Ladder' \
npm run verify:browser
```

At 2026-11-25 13:02 local time it returned exit code 0 and `PASS`: **8 assertions**, zero console/page errors, four screenshots present, and no listing creation. A, B, and the development server remained available before and after the run. Result: [independent-a-browser-result.json](independent-a-browser-result.json).

This independent PASS clears the original direct A-browser blocker only. It does not independently approve the remediation changes made afterward.

## After-green remediation

| Review finding | Remediation and regression evidence |
|---|---|
| Admin survived allowlist removal | The server allowlist now determines both promotion and demotion. `BASE-ID-05` covers admin → user → admin, and the `admin-demotion-removed` mutation proves the demotion assertion goes red on the old logic. |
| `deletedAt=0` bypassed the truthiness filter | Public listings now require `deletedAt === undefined`. `BASE-PUB-04` covers epoch-zero deletion, and `epoch-deletion-exposed` proves the old filter goes red. |
| Anonymous live accepted imprecise rejection evidence | The live helper now asserts the captured `error.data === "Not authenticated"` and records the actual value as `listMineErrorData` / `createErrorData`; it neither relies on wrapped `message.includes` nor returns a hardcoded success value. This final precision issue was `AG-LIVE-01` in independent review, then passed a focused independent rerun. See [live-anonymous-after-green-fixes-result.json](live-anonymous-after-green-fixes-result.json). |
| Legacy screenshot width did not match its label | The old 1895 px signed-in desktop image was replaced with a new capture whose CSS viewport is 1440 × 900. The script asserts expected CSS viewport dimensions and also records actual PNG IHDR dimensions. Full-page PNGs are 17 px narrower on this Windows browser because of the vertical scrollbar; the two measurements are no longer conflated. |
| Browser failure paths lacked reliable cleanup | The script now closes only its created signed-in page and incognito context in `finally`, records cleanup failures, writes a result even when connection/assertion fails, and uses a 60-second screenshot timeout. It never closes the persistent browser. |
| Any nonzero mutation exit counted as red | Every mutation now requires its targeted assertion signature; missing signatures are `INVALID RED`. Two new mutations cover the review regressions. |

Post-remediation browser results independently reproduced by the focused reviewer:

- A: **8/8 PASS**, zero console/page errors, zero cleanup errors, and four viewport/image metadata records: [independent-remediation-a-browser-result.json](independent-remediation-a-browser-result.json).
- B: **8/8 PASS**, zero console/page errors and zero cleanup errors: [independent-remediation-b-browser-result.json](independent-remediation-b-browser-result.json).
- The deliberate owner-isolation failure and unused-CDP-port failure were also independently reproduced with the expected error signatures and `cleanupErrors: []`.
- The reviewer initially returned `BLOCKED` only for `AG-LIVE-01`: the live helper used wrapped-message `includes` and then returned a hardcoded label. After the exact `error.data` fix, the same review session independently reran the anonymous live check to PASS and reported no remaining must-fix items. Its scoped after-green verdict is therefore **PASS**.

## Nullable current-profile decision

The user selected nullable semantics for `users.current`: anonymous callers and authenticated users without an initialized profile receive `null`. Protected listing functions remain unchanged and still reject anonymous callers with `Not authenticated`.

`BASE-ID-06` covers both nullable cases and verifies that `listMine` remains protected. A fresh independent narrow review confirmed **25/25 contracts**, lint, TypeScript, production build, and the live combination of `currentUser: null` plus exact `listMineErrorData` / `createErrorData`. Result: [independent-nullable-live-result.json](independent-nullable-live-result.json).

## Anonymous live development check

Command:

```bash
npm run verify:live:anonymous
```

Final independently reproduced nullable result: [independent-nullable-live-result.json](independent-nullable-live-result.json).

- Public query returned two synthetic listings with exactly `_id/name/category/condition/description/status`.
- Anonymous `users.current` returned `null`.
- Anonymous `listMine` and `create` were rejected with actual `error.data` equal to `Not authenticated`.
- No listing was created by the probe.

An earlier harness run produced passing assertions and then exited unsuccessfully because it called a nonexistent client-close method. That run is not counted as a final PASS; the harness was corrected and rerun successfully.

## Browser smoke

Command:

```bash
npm run verify:browser
```

Final independently reproduced post-remediation result: [independent-remediation-a-browser-result.json](independent-remediation-a-browser-result.json).

- Anonymous sign-in CTA is visible and the listing manager is absent.
- Category filtering and the zero-result empty state work.
- Signed-in profile initialization, enabled publishing, and the existing owner-scoped listing are visible.
- CSS viewports are asserted at desktop 1440 × 900 and mobile 390 × 844; actual PNG dimensions are separately recorded.
- No horizontal overflow and no browser console/page errors were reported.

Evidence images:

- [Anonymous desktop](anonymous-desktop-1440.png)
- [Anonymous mobile](anonymous-mobile-390.png)
- [Signed-in desktop](signed-in-desktop-1440.png)
- [Signed-in mobile](signed-in-mobile-390.png)

The images contain only the LendLoop application and synthetic listing data. The small Next.js development indicator is development chrome, not product UI. Repository copies were hash-matched with their capture sources; the replaced signed-in desktop was SHA-256 matched with the final post-build capture.

## Two-user live verification

The user created a second Clerk test account through the B browser profile. Credentials and verification codes were not read or recorded.

Commands:

```bash
LENDLOOP_CDP_URL=http://127.0.0.1:17360 \
LENDLOOP_CREATE_LISTING_NAME='Test B Ladder' \
LENDLOOP_EXPECT_LISTING_NAME='Test B Ladder' \
LENDLOOP_FORBIDDEN_LISTING_NAME='Test Cordless Drill' \
npm run verify:browser

LENDLOOP_CDP_URL=http://127.0.0.1:17359 \
LENDLOOP_FORBIDDEN_LISTING_NAME='Test B Ladder' \
npm run verify:browser

npm run verify:live:anonymous
```

Results:

- User B created `Test B Ladder` through the real form; B's `My listings` contained that listing and not `Test Cordless Drill`.
- User A's `My listings` contained `Test Cordless Drill` and not `Test B Ladder`.
- The final anonymous query returned two synthetic listings with the same exact six-field public whitelist; anonymous protected calls remained rejected.
- A and B browser runs passed with zero console/page errors. Signed-in desktop CSS viewports were explicitly fixed at 1440 × 900 before capture.

Evidence:

- [User B result](user-b-browser-result.json) / [desktop](user-b-desktop-1440.png) / [mobile](user-b-mobile-390.png)
- [User A after B result](user-a-after-b-browser-result.json) / [desktop](user-a-after-b-desktop-1440.png)
- [Two-user anonymous result](live-anonymous-two-users-result.json) / [public desktop](two-user-anonymous-desktop-1440.png)

The two named listings are intentionally retained as synthetic development fixtures. No broad deletion, session reset, or user cleanup was performed.

## Harness defects corrected during this baseline

- Corrected a mock variable typo and Vite glob typing before accepting the first green run.
- Made the mutation runner create its parent evidence directory safely.
- Removed an invalid Convex client-close call and avoided a generated-module warning in the live runner.
- Added explicit process exit for CDP-based browser verification; created pages and the incognito context are cleaned up first, while the persistent browser remains open and signed in.
- Waited for the asynchronous owner query before asserting listing visibility.
- Waited for real public rows before taking final anonymous screenshots; an earlier loading-state screenshot was rejected as evidence.
- Explicitly fixed signed-in desktop viewports at 1440 × 900. Earlier CDP captures inherited window dimensions and were not accepted as correctly labeled 1440 evidence; A and B were rerun without creating another listing.
- Running `next build` while the development server was active corrupted the shared `.next` development state and produced webpack/React Client Manifest errors in both browser profiles. The old server was stopped, only the generated `.next` directory was removed, and the full proxy-chain development server was restarted. The complete browser smoke then passed again with zero console errors: [post-recovery result](browser-post-cache-recovery-result.json). Future builds must not share a live development `.next` directory.

These are verification-harness corrections, not claimed product defects. The admin-demotion and epoch-zero deletion findings were product defects and are recorded separately above.

## Role-based user walkthrough

A separate walkthrough executor followed anonymous, A, and B user goals through real browsers, including one explicitly authorized `Walkthrough A Hammer` publication. The implementation orchestrator reviewed its findings and required a corrected rerun after the executor initially confused boundary-valid inputs with invalid ones.

The corrected evidence confirms no new product authorization or listing-logic defect. It records UX observations about delayed sign-in CTA initialization, native browser validation feedback, enabled empty-form submission, and the limited post-publish next step. It also discloses one accidental but valid `Ab` fixture created by the executor's initial boundary mistake; no cleanup was attempted.

Full report and public-safe screenshots: [role-walkthrough.md](role-walkthrough.md). The user approved this role walkthrough and the identity/listing visual baseline on 2026-11-25 at 17:27 local time.

## Remaining baseline gates

- **Scoped verification-baseline independent review: PASS**, including after-green remediation and the nullable current-profile follow-up. This does not approve unimplemented loans, admin UI, n8n, or future changes.
- **User role-walkthrough and visual review: PASS — 2026-11-25 17:27 local time**. The baseline is complete; its UX observations are accepted as loans interface requirements rather than blockers.
- The repository still has no commit; these results currently prove same-workspace execution, not reproduction from a committed version.
- No remote CI has been added. Live credentials remain outside CI configuration.
