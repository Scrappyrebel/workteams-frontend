# WorkTeams billing acceptance — December 2, 2026
Development candidate only. No production SQL, subscriptions, credentials, charges or app release.

## Defect reproduced and fixed
Two concurrent calls of the actual plan-change handler both submitted a provider mutation in the synthetic provider/DB harness. A request following an uncertain provider result could also switch to a different target before reconciling the first operation.

A new review-only workteams_plan_changes register reserves one pending attempt per company before Stripe mutation. A stored operation ID becomes the Stripe idempotency key and result metadata. Pending attempts are never automatically expired or cleared. Retries may reconcile the exact matching result, but may not resubmit an uncertain charge or change its target. Fresh company and subscription ownership/state are rechecked after reservation. Current in-app confirmation and create_prorations behavior remain unchanged. Cancellation and pending-update holds refuse a plan mutation; overdue customers retain the separate cancellation route.

The new schema must be independently reviewed and explicitly approved before installation. A missing register causes the development route to refuse mutation, not fall back to unsafe behavior. No migration has been applied.

## Actual tests
- 13 actual plan-handler runtime cases pass with synthetic provider/database I/O. Includes two competing requests, ambiguous result and target-change refusal, matching-result retry, owner/app/customer/item checks, cancellation/pending-payment holds, missing schema, fresh company drift, DB save failure and same-price replay.
- 28 actual webhook handler cases pass with real Stripe SDK HMAC verification and synthetic provider/database I/O.
- Existing in-app billing source checks pass unchanged.
- Full npm run build passes, including all configured prebuild checks and optimized build.
- Real PostgreSQL 17.12: 24 top-level assertions pass. Both purchase and plan reservation races actually wait on a lock in a second session, then yield one winner and a 23505 competitor. Other-company progress, anonymous/authenticated read/insert denial, service-role deletion denial, completion constraints, same-price rejection, RLS enablement and cross-company Stripe-result uniqueness are checked.

Native schema digests:
- workteams-purchase-attempts-review-candidate.sql: 44c872dfdb0e1de15f28c729670deda80795a6cfc3d53575cc24ed8266f8e81f
- workteams-plan-changes-review-candidate.sql: 141e2c8528fce85c3e92ddd3b6681612e280460a1031cecc7e88e776323cc2a8

## Native reproduction
```sh
npm install --prefix /tmp/workteams-billing-runtime --ignore-scripts --no-audit --no-fund --save-exact embedded-postgres@17.12.0-beta.19
WORKTEAMS_BILLING_NATIVE_RUNTIME_MODULE=/tmp/workteams-billing-runtime/node_modules/embedded-postgres/dist/index.js npm run check:billing-native
```
This separate test runtime is not an application dependency or paid service. The runner verifies the pinned version, creates a fresh generated temporary cluster, listens only on 127.0.0.1, verifies database name/current user/fresh tables and roles, and removes only its own cluster. It accepts no database URL or hosted credentials. Require the BILLING_NATIVE_ACCEPTANCE_PASS receipt, not an exit code or empty log alone. CI includes both runtime suites and this native check.

## Remaining acceptance
Actual Stripe API mutation, actual deployed signed webhook delivery, complete app/database/provider transactions, webhook reconciliation races, cancellation/payment races across the complete workflow, unrelated-subscriber browser use, independent audit and production release remain outstanding. Runtime mocks and native constraint tests are complementary; neither is live payment acceptance.

The public checkout construction hold remains. Existing clock/offline/video/Communication Book/Telegram/scheduling/customer-isolation policies were not changed. Build-generated local service-worker output was restored and is not part of this billing change.
