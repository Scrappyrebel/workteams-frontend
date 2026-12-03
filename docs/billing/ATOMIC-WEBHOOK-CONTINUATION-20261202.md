# Atomic subscription webhook continuation — December 2, 2026

Draft follow-up to WorkTeams #265 exact head 62529ef523cb15a6cc6158a11e1f881429e3fbfe. Preserve that checkpoint and all previous purchase/plan reservation functionality. No production SQL, billing activation, payment, checkout, product, credential, clock, offline, scheduling, video or Communication Book changes.

## Implementation
The subscription path now calls one service-role-only RPC for event reservation/locking, verified company snapshot comparison, app-owned price lookup, entitlement update, immutable scoped receipt and processed_at. These commit together or roll back together. Duplicate deliveries lock the same event; distinct events serialize on the company and reject changed snapshots for retry. Receipt identity binds event to company/customer/subscription. Missing RPC or database errors return sanitized retryable 500; no unsafe write fallback. Existing Stripe raw-body HMAC and customer/subscription/app/price ownership checks remain.

Existing active/trialing entitlement and terminal cancellation rules remain. Unknown future statuses remain denied paid access. The one-time staffing branch remains separate. No SDK/package dependency was changed. Proposed SQL is outside migrations and must be independently reviewed and explicitly approved before installation; do not deploy a route that requires an uninstalled reviewed schema.

## Actually tested before executor loss
30 actual handler/HMAC cases passed with Stripe SDK 23.0.0 and synthetic provider/database I/O. This includes the original 28 cases plus missing/throwing RPC failures. An initial run accidentally resolved older cached SDK 17.7.0; it was repeated with isolated Stripe 23.0.0, matching the project's existing declared SDK family. No actual Stripe network call or charge.
Read-only production schema inspection confirmed the existing companies billing column types and stripe_webhook_events shape. No customer rows were read or modified.

## Not yet verified — must resume here
The native harness was written to drive the actual signed handler against real PostgreSQL, with duplicate/distinct simultaneous events, injected completion failure rollback/retry, foreign app/price rejection, current canceled state over stale payload, unknown status deny, ambiguous catalog, cross-company event replay and role/receipt ACL tests.
Its first startup attempt stopped BEFORE fixture setup because inet_server_addr()::text included /32. The address guard was corrected to host(inet_server_addr()). Before it could rerun, the selected execution environment became unavailable. NO native atomic-webhook pass exists. During remote preservation, the fixture reset was also corrected to clear/reseed the price catalog between cases. The saved native runner and formatted remote checkpoint have not been executed since that interruption.

Hosted CI includes a disposable PostgreSQL 17.6 service on localhost:55432 and isolated test-only pg@8.16.3. Require ATOMIC_WEBHOOK_NATIVE_PASS, not a skipped preview or empty result. Full application build, protected configured regressions, hosted checks, actual Stripe/deployed signed delivery, cancellation/payment complete-flow races, unrelated-subscriber browser acceptance, independent review and explicit production authorization remain.

Local source before interruption: /workspace/scratch/649fe3e4e0cb/workteams-atomic-webhook . The GitHub draft is authoritative if scratch is missing.

## December 3 follow-up

Hosted run 47206315110 verified the initial consolidated WorkTeams billing candidate, including the application build and 10 native PostgreSQL checks. The retired-price follow-up additionally permits terminal cleanup when Stripe verifies the exact existing customer/subscription binding even if the price left the catalog. That path cannot bind a new subscription or grant an unknown tier. The follow-up passed 31 signer/handler cases locally and adds a dedicated native regression.
