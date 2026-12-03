# Role-based identity and listing walkthrough — 2026-11-25

> Status: **approved by the user on 2026-11-25 at 17:27 local time**. No new product authorization or listing-logic defect was confirmed. The identity/listing baseline is released, and the UX observations below will be addressed in the loans interface contract rather than in a separate pre-loans UX rewrite.
> Scope: anonymous discovery, signed-in publishing, owner isolation, validation feedback, and responsive presentation. Loans, requests, approvals, returns, editing, and deletion are outside the implemented scope.

## Method

A separate walkthrough executor followed role goals through Playwright CDP rather than only replaying the existing smoke assertions. It used an isolated anonymous context and new pages in the existing signed-in A/B browser profiles. It did not read business implementation before the walkthrough or change source, tests, or documentation.

The implementation orchestrator then reviewed the report, boundary inputs, form implementation, and key screenshots. This review was necessary because the executor initially misclassified one valid boundary case; that false positive was retracted before this evidence was accepted.

## Role paths and observed results

| Role | Path | Observed result |
|---|---|---|
| Anonymous visitor | Open home → inspect available actions → Garden → All tools | Public shelf and category empty state worked. No listing manager or owner-private fields appeared. A sign-in CTA was present after authentication initialization; its brief delayed appearance is noted below. |
| User A | Inspect `My listings` → attempt boundary-invalid input → publish one authorized synthetic fixture | Existing `Test Cordless Drill` was present and B's ladder was absent. The authorized `Walkthrough A Hammer` was created exactly once and appeared in both the public shelf and A's own list. The form cleared and displayed `Listing published to the live shelf.` |
| User B | Inspect public shelf → inspect `My listings` | B could see A's new hammer publicly. B's own list contained only `Test B Ladder`, not A's drill or hammer. Public and private sections were visibly distinct. |
| Anonymous after publishing | Revisit the public shelf | Four public synthetic listings were visible, including the new hammer. No publishing area or owner-private fields appeared. |
| User A on narrow viewport | Inspect the listing form and own list at 390 × 844 | No horizontal overflow or obvious text/form clipping was observed. The small Next.js development indicator is development chrome, not product UI. |

## Boundary-input correction and accidental fixture

The executor first tried `Ab` and `Too short.` as supposedly invalid input. These values are respectively **2 and 10 characters**, exactly the documented minima for name and description. Publishing them was correct behavior, not missing validation.

That initial report finding was withdrawn. The resulting `Ab` listing was an accidental successful write outside the explicitly authorized `Walkthrough A Hammer` fixture. It remains in the development data and is disclosed here; no deletion or broad cleanup was attempted. Listing deletion is not implemented, so its later disposition requires a separate user decision rather than an improvised database operation.

A corrected run then used genuinely invalid values:

- name=`a` — 1 character;
- description=`short` — 5 characters.

The browser's native `minlength` validation blocked submission on the name field, displayed a localized validation bubble, preserved the entered values, and created no listing. Public and owner counts remained four and three respectively. Structured observation: [role-walkthrough-corrected-invalid.json](role-walkthrough-corrected-invalid.json).

The corrected run exercised the first invalid field only. Deterministic contract tests separately cover both name and description boundaries, including rejection without partial writes.

## UX and guidance observations

These are usability observations, not claims that authorization or backend validation is absent:

1. **Brief sign-in entry gap**: in one measured anonymous load, the result count appeared about 0.5 seconds before the header sign-in CTA. The hero's smaller sign-in guidance remained visible. A stable loading placeholder could reduce uncertainty during authentication initialization.
2. **Enabled empty-form submit**: the publish button is enabled once the profile is ready, even with an empty form. Native `required` / `minlength` validation works, but users learn the limits only after submitting. Visible length guidance or product-owned inline errors could make the rules clearer.
3. **Browser-native validation presentation**: the corrected invalid attempt was explained by a Chrome-localized native bubble, not product-styled inline feedback. This is functional but less consistent with the product's visual language.
4. **Thin post-publish next step**: the success status line confirms publication, but it does not explain that the tool is now public or where to find it next. More specific confirmation copy could help first-time users. Loan-specific guidance belongs to the later loans milestone and should not be promised prematurely.
5. **Positive information architecture**: public/private section labels, the owner-privacy note, and the category empty-state guidance were clear in the observed paths.

No new product-logic must-fix item was confirmed by this walkthrough. The user decided on 2026-11-25 at 17:27 local time to release the current baseline and address the UX observations in the loans interface contract.

## Final development fixture state

- Public shelf: `Walkthrough A Hammer`, `Ab`, `Test B Ladder`, `Test Cordless Drill` — four synthetic listings.
- A's own list: hammer, `Ab`, drill — three listings.
- B's own list: ladder only — one listing.
- No duplicate authorized hammer was found.
- The accidental `Ab` fixture is retained and disclosed; no data cleanup was performed.

## Evidence

- [Anonymous final public shelf](role-walkthrough-anonymous-final.png)
- [A after authorized publication](role-walkthrough-a-publish.png)
- [Corrected invalid submission with native validation](role-walkthrough-invalid-native.png)
- [B public and owner-scoped views](role-walkthrough-b-home.png)
- [A narrow-screen form and own list](role-walkthrough-a-mobile.png)
- [Corrected invalid-run structured result](role-walkthrough-corrected-invalid.json)

The walkthrough reported zero console/page errors. Its newly created pages and anonymous context were closed; the persistent A/B browsers and development server remained available. No commit, push, publication, or secret/session access was performed.
