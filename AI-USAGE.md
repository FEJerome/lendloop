# AI Usage and Human Review

> Final public version (2026-12-07). Claims are reconciled with the verification record (`docs/verification.md`) and the preserved evidence under `test-results/` and `docs/evidence/`.

## Current stage

LendLoop was built by a human owner orchestrating AI sessions, with every increment passing deterministic verification and independent re-review before delivery. **All eight Definition-of-Done items have evidence**: 83 contract tests, 27 mutation-red probes, 28/28 real two-user A/B assertions, real cloud admin acceptance, real-backend date-ceiling rejections, and a fully verified live n8n automation loop. The repository is public, and a bilingual interactive demo (browser-only preset data) is embedded in the owner's bilingual blog.

Milestones:

| Date | Milestone | Human gate |
|---|---|---|
| 2026-11-19 → 11-25 | Requirements, data model, state machine, public shelf, identity/listings, loans vertical slice | Owner approved schema, state machine, and scope |
| 2026-11-28 → 12-02 | Cross-fixture verification hardening, zero-context exploration, F2/F5 fixes | Two independent re-reviews + owner role/visual approval |
| 2026-12-03 | F1 date ceilings, F4 badge semantics, admin contract, CONTRIBUTING | Owner ruled semantics and authorized private push |
| 2026-12-03 → 12-04 | Admin slice and n8n deterministic slices, clean-clone fix | Independent re-reviews (PASS) |
| 2026-12-07 | Control-plane unblocked: full push, admin cloud acceptance, real-backend F1 proofs, full n8n live loop | On-site execution + independent DeepSeek Flash re-review |
| 2026-12-07 | Bilingual blog demo, dual-site deployment, pre-publication sanitization, repository made public | Owner authorized deployment and publication separately |

## Human responsibilities demonstrated

- Defined the purpose, scope, and delivery boundaries; approved the data model, loan state machine, and listing-allocation behavior.
- Rejected an environment-variable-only reminder configuration because the product includes an admin experience; limited reminders to one global policy.
- Required real timestamps and a truthful process record, including preserved FAIL runs — never a retrospective success narrative.
- Paused feature work until a reproducible verification baseline existed; required sanitized verification evidence to live in the repository.
- Ruled the F1 date ceilings and F4 badge semantics; performed role/visual approvals; chose to retain the accidentally published `Valid Name` listing as the designated real soft-delete acceptance object.
- Authorized autonomous implementation windows with written pending-decision lists, then cleared those decisions on return.
- **Chose the demo's language strategy**: the interactive demo is bilingual (zh/en) while the production app and repository stay English-only; deliberately did not expand to more languages, and kept the demo in the main branch rather than a long-lived fork.
- **Authorized deployment and publication as separate, explicit decisions**, after a full pre-publication secret/privacy/history review (internal field notes removed from git history; internal session names neutralized).
- Chose the good-faith AI-assistance disclosure wording for the job application instead of any literal self-misrepresentation.

## Collaboration model evolution

- **Tiered review ("inspect the seal, not every brick")**: the owner approves only irreversible decisions (schema, state machine, authorization, external contracts, deployment, publication); each slice ships a review pack (file map, decision log with flagged autonomous choices, spot checks); mechanical fixes need only outcome reports.
- **Two-stage verification**: implementation self-check, then a fresh independent reviewer reruns every command; verdicts, including BLOCKED, are preserved and never rewritten.
- **Zero-context exploration**: a fresh agent with no source knowledge explores as a real user; the orchestrator re-verifies each finding, discards false positives, and converts real defects into regressions. An accidental listing publication was self-reported and retained for the record.
- **On-site collaboration**: a dedicated project-space session executed the n8n live verification and the blog demo integration via task cards from the orchestrator, keeping the work visible to the owner in real time; independent re-review always remained a separate zero-context session, never the implementer.
- **Model routing with explicit boundaries**: main orchestration on Kimi K3.1 Pro; background sessions used K3 High, then DeepSeek Flash under a short-lived dispatch rule, then a dual-tier K3 High / K2.8 rule. Running sessions never switch models; every task card states model, concurrency, and failure handling. A Kimi 429 quota cutoff interrupted the n8n implementation and the orchestrator completed it — recorded, not hidden.

## AI responsibilities demonstrated

- Read and translated the assignment; drafted the data model, state machine, authorization matrix, and automation contract; revised designs after human review.
- Implemented the public UI, identity/listings, the loans vertical slice, admin, automation, and the demo; corrected middleware recursion, credential, and dependency issues.
- Built the verification system itself: deterministic contracts, mutation-red proofs, anonymous/live checks, real A/B suites, clean-clone reproduction — and fixed harness defects before accepting green results (including its own false positives).
- Diagnosed production-grade issues in the open: a Clerk handshake redirect, an n8n `append`-operation incompatibility that silently hung webhooks, a `responseCode` placement change, and a Windows lowercase-drive-letter Vitest failure.
- Executed deployment steps under explicit authorization with MD5-verified artifact replacement, backups, and rollback paths; performed the pre-publication history sanitization and re-verified it.

## Process record

The working source is a Chinese project field-notes file kept in the owner's private workspace; it is intentionally **not included in this public repository**. The public account of the work is this document plus `docs/verification.md`. No private chat transcripts, internal personas, private project names, credentials, or unsupported production claims are published.

## Verification principle

AI-generated output remains a draft until checked. Implementation claims must point to reproducible verification. Unrun checks and known limitations are stated explicitly rather than replaced with a generic claim of success.
