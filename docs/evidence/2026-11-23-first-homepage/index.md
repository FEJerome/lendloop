# First homepage walkthrough — 2026-11-23

## Scope actually tested

- Local Next.js development page at `http://127.0.0.1:3000/`.
- Direct HTTP request returned `200`, `text/html; charset=utf-8`.
- Desktop viewport: 1440 × 900, full-page screenshot.
- Mobile viewport: 390 × 844, full-page screenshot.
- `All tools` showed 6 sample listings.
- `Garden` showed 1 listing and its pressed state.
- `Kitchen` showed 0 listings plus the explicit empty-state guidance.
- `Outdoor` at the mobile viewport showed 2 listings.
- Desktop H1 occupied two lines after the visual correction.
- Desktop and mobile checks found no horizontal overflow; filter buttons remained inside the viewport.
- Sign-in was disabled and the page explicitly stated that Clerk is a later milestone.
- Browser console: **0 errors and 0 warnings**.

## Evidence files

- [Desktop — 1440 px](desktop-1440.png)
- [Mobile — 390 px](mobile-390.png)

Both repository screenshots were compared byte-for-byte with the captured source files.

## Interpretation boundaries

- Listings are static sample data, clearly labeled in the UI; this is not a Convex data-path test.
- The sign-in control is intentionally disabled; no authentication behavior was tested.
- The small Next.js `N` development indicator visible in captures is development chrome, not product UI.
- This is implementation self-review, not independent review or the user's final visual approval.
