# AI Usage and Human Review

> Working document. Final claims will be reconciled with the project field notes and verification evidence before publication.

## Current stage

Planning, requirement analysis, repository documentation, and the implementation milestones have involved Kimi K3.1 Pro. A separate role-based walkthrough used a K2.8 execution agent for bounded browser operations and evidence collection, with the orchestrator reviewing its findings rather than accepting them as a verdict. The current development build includes real Clerk sessions, Convex user profiles, live public and owner-scoped listings, category filtering, and a complete loans vertical slice with requests, decisions, cancellation, return, allocation, audit events, and frontend/backend UTC date validation. Independent review and final user role/visual approval for loans remain pending. Admin and automation remain unimplemented.

## Human responsibilities demonstrated so far

- Defined the purpose and delivery boundaries of the project.
- Chose scope and approved the implementation constraints.
- Approved the loan state machine and listing-allocation behavior.
- Rejected an environment-variable-only reminder configuration because the product includes an admin experience.
- Limited reminder configuration to one global policy rather than item-specific rules.
- Required real timestamps and a truthful process record rather than a retrospective success narrative.
- Paused new feature development until the existing behavior had a reproducible verification baseline.
- Required verification assets and sanitized evidence to live in the project repository for future public review.
- Requested a role-based user walkthrough and explicitly authorized one named synthetic publication fixture.
- Chose nullable semantics for the anonymous current-profile query.
- Retains separate approval for account registration, payment, publication, and formal job application.

## AI responsibilities demonstrated so far

- Read and translated the assignment source.
- Identified the distinction between item `condition` and availability status.
- Drafted the initial data model, state machine, authorization matrix, and automation contract.
- Proposed alternatives and documented trade-offs.
- Revised the reminder design after human review.
- Migrated the current requirements and process record into the project repository.
- Implemented the first public UI and the live identity/listing milestone.
- Diagnosed and corrected middleware recursion, incomplete copied credentials, and dependency compatibility issues.
- Kept a factual Chinese decision and debugging record, including failed attempts and security remediation.
- Built deterministic contract tests, isolated mutation-red checks, anonymous live verification, and browser smoke for the existing milestone; corrected harness defects before accepting final green results.
- Executed anonymous/A/B role-based browser walkthroughs and captured UX observations. The orchestrator rejected an initial boundary-input false positive, required a genuinely invalid corrected run, and disclosed the resulting accidental fixture rather than accepting the agent's initial verdict.
- Implemented the loans vertical slice from an approved task contract: participant-scoped queries, server-derived lender snapshots, atomic state/listing/event transitions, three workshop views, real A/B acceptance, and product-owned frontend plus authoritative backend UTC date validation.

## Process record

The working source is the Chinese project field-notes file at `docs/process/collaboration-history.zh.md`. It is an internal record and is not automatically suitable for publication.

The intended delivery sequence is:

1. Preserve engineering-relevant decisions, corrections, failures, and evidence in the field notes.
2. Produce a structured, complete Chinese process document with privacy and secret review.
3. Produce a concise English account of actual model usage, human decisions, corrections, and verification.

The final English document will not publish private chat transcripts, internal personas, private project names, credentials, or unsupported claims of production experience.

## Verification principle

AI-generated output remains a draft until checked. Implementation claims must point to reproducible verification. Unrun checks and known limitations will be stated explicitly rather than replaced with a generic claim of success.
