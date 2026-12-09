# WorkTeams protected core inventory

The following paths and their direct dependencies require owner authorization before modification. Expansions may continue outside this boundary only after protected-core acceptance.

## Timekeeping and recovery

- app/api/time/** — server clock-in/out routes.
- app/app/[companyId]/time/** — employee time-clock and active-shift UI.
- lib/punch-outbox.mjs
- lib/offline-context.mjs
- lib/cold-clock-identity.mjs
- lib/cold-clock-client.mjs
- scripts/build-cold-clock.mjs
- public/sw.js

## Evidence, location, routing, and security

- components/EndShiftProof.js — separate video/book state, failed-upload recovery, overrides, and timers.
- lib/media-vault.mjs — entry-scoped durable media queue for pending video and book captures.
- lib/clockout-intent.mjs — entry-scoped original finishing-attempt identity and timestamp.

- app/app/[companyId]/comm-book/**
- lib/no-book-proof.js
- app/api/locations/geofence-check/route.js
- lib/location-geofence-validation.mjs
- lib/workteams-private-b2.mjs
- lib/workteams-internal-telegram-delivery.mjs
- middleware.js
- supabase/** — timekeeping, scheduling, GPS, evidence, RLS, storage, and payroll definitions.

Existing targeted checks cover protected clock/video, proof receipts, punch recovery, offline repair, timestamps, geofencing, iPhone video, Communication Book pictures, and offline clock behavior. The protected-core workflow runs them plus the full build on every pull request and main push.

A protected defect submission must identify the exact defect, affected paths, correction, risk, and regression plan. The workflow declaration is not a substitute for CODEOWNERS review or owner acceptance.
