# AI Usage and Human Review

> Working document. Final claims will be reconciled with the project field notes and verification evidence before publication.

## Current stage

Planning, requirement analysis, repository documentation, and implementation are orchestrated by the main session (Kimi K3.1 Pro). Background implementation/review sessions were fresh K3 High until the owner's 2026-12-03 dispatch rule changed all new independent background sessions (including independent review) to DeepSeek Flash with explicit per-task cost/concurrency/failure boundaries; running sessions never switch models. The loans vertical slice, application shell, real-time actionable badge, and the exploration-driven fixes passed two independent K3 High focused re-reviews plus the user's role/visual approval (2026-12-03). The verified baseline (`547186f`), the F1/F4 increments (`e3e2207`), and the admin slice (`75cc509`) are committed and pushed to the owner's **private** GitHub repository, each with an independent focused re-review (PASS, no blocking findings). The n8n automation slice was implemented in two legs after a 429 quota cutoff, then completed end-to-end on 2026-12-07 after the Convex control plane became reachable: all functions pushed, real cloud admin acceptance (including the `Valid Name` soft-delete), real-backend F1 rejection proofs, 28/28 A/B regression, and the **full n8n live loop** (notification round trip, replay dedup, signature negatives, overdue daily/once, retries + error workflow) verified on-site in a dedicated project session and independently re-reviewed by a DeepSeek Flash session (PASS), with two n8n 1.74.3 compatibility root causes fixed and a signed receipt-existence precheck added for replay dedup. All eight Definition-of-Done items now have evidence; publication, deployment, and formal job application remain separate owner approvals.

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
- Ruled the F1 date ceilings and the F4 actionable-badge semantics (2026-12-03), performed the final role/visual approval of the baseline, and authorized commit+push to a private repository.
- Chose to retain the accidentally published `Valid Name` listing as the designated real soft-delete acceptance object for the future admin feature.
- Authorized autonomous implementation with a single final review (2026-12-03): the orchestrator proceeds without step-by-step judgments, logs every autonomous decision, and leaves publication/deployment/application as separate approvals.

## Collaboration model evolution (2026-12)

- **Tiered review ("inspect the seal, not every brick")**: the owner approves only irreversible decisions (schema, state machine, authorization, external contracts, publication); each finished slice ships a "review pack" (file map, decision log with explicitly flagged autonomous choices, 1–3 five-minute spot checks); mechanical fixes need only outcome reports.
- **Two-stage verification**: implementation self-check, then a fresh independent reviewer reruns every command; verdicts (including BLOCKED) are preserved, never rewritten.
- **Zero-context exploration**: a fresh agent with no source-code knowledge explores as a real user; the orchestrator re-verifies each finding, discards false positives, and converts real defects into regressions. The explorer's accidental listing publication was self-reported and retained for the record.
- **Autonomous windows**: when the owner is away, in-contract fixes proceed while semantic/publication decisions are parked in a written pending-decision list for later clearance.
- Model routing: main session = Kimi K3.1 Pro. Background sessions were fresh K3 High until the 2026-12-03 owner dispatch rule: every new independent background session (research, implementation, testing, independent review) now uses DeepSeek Flash on a metered channel with per-task cost caps, concurrency 1, and explicit failure handling (stop and preserve the scene; never auto-switch back to Kimi or add budget). Running sessions never switch models. The n8n implementation leg was cut off by a Kimi 429 five-hour quota and completed by the orchestrator; its independent review was the first DeepSeek Flash session under the new rule.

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

The working source is a Chinese project field-notes file kept in the owner's private workspace. It is an internal record and is intentionally **not included in this public repository**.

The intended delivery sequence is:

1. Preserve engineering-relevant decisions, corrections, failures, and evidence in the field notes.
2. Produce a structured, complete Chinese process document with privacy and secret review.
3. Produce a concise English account of actual model usage, human decisions, corrections, and verification.

The final English document will not publish private chat transcripts, internal personas, private project names, credentials, or unsupported claims of production experience.

## Verification principle

AI-generated output remains a draft until checked. Implementation claims must point to reproducible verification. Unrun checks and known limitations will be stated explicitly rather than replaced with a generic claim of success.
