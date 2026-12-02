# Clock-out timestamp incident repair

Prepared December 1, 2026, against production/main commit
`041adc7013d221d8f3b3f0bf3efad54767dcb5df`.

## Findings

The deployed validator gives one management-review message for three conditions:
invalid original timestamp, timestamp later than API server Date.now(), or finish
before clock-in. Its future check has zero tolerance. A rejected punch is stored
as blocked on the originating device; it is absent from the time_entries table.
A later retry can succeed once server time passes the unchanged original.

The production incident was recovered using the existing Try again action.
The server saved the original finishing time, with a separate later receipt time.
No production writes were made by this repair. Personal incident records and
identifiers are intentionally excluded from this public repository document.

The original rejection did not log its timestamp/reason/offset, and the phone's
original failure payload is unavailable. Recovery of the unchanged valid finish
after clock-in is consistent with the ahead-of-server branch; the exact original
phone/API clock difference cannot be reconstructed from the screenshot or logs.
Do not claim an exact historical offset or a proven phone configuration cause.

Production records showed one open entry at investigation and no reversed
recorded punches. This does not enumerate rejected punches on other devices.

## Behavior

- All future punches remain rejected by the validator. For a timestamp at most
  60 seconds ahead, the API returns retryable 503 rather than permanent 400.
  The outbox waits for the server to catch up and saves the exact original.
  It does not round, clamp, subtract an offset, or substitute delivery time.
- Larger positive differences, reversed chronology and invalid timestamps stay
  blocked for management. Absolute timestamps must include a timezone offset.
- Rejections carry a distinct code, original time, server time, entry start and
  measured difference. Outbox storage retains diagnostic evidence. Blocked
  screens expose the original timestamp, punch/entry IDs and rejection details.
- A separate authenticated manager review transaction locks the entry, checks
  company membership/role and expected revision, inserts an audit record, then
  closes the existing entry. Failed audit insertion rolls back the correction.
  Reviewed duplicates acknowledge the same result; competing closures fail.
- The audit stores actor, review time, raw original timestamp, punch ID, approved
  finish, reason, previous finish and previous revision. Managers can view the
  records in the Time Clock. Employees cannot read or write the review table.
- The manager chooses and documents any correction to a bad device clock. The
  original device timestamp remains in the audit. No implicit time correction.
- Video/book uploads, proof policies/status, evidence rows, GPS, schedule windows,
  watchdogs and normal manager-clock behavior are unchanged.

## Verification

- Full npm prebuild, including existing protected-clock/video/book, proof,
  IndexedDB, outbox, offline shift and recovery checks.
- New real-route/outbox test: small positive skew rejects initially, survives a
  restart, saves the unchanged original after catch-up, survives a lost response
  and confirms one write on retry.
- New PostgreSQL/PGlite behavior tests: role/tenant denial, revision conflict,
  missing reason, future/reversed time, audit-failure rollback, reviewed replay,
  competing closure, audit permissions/privacy and preserved video/book/status.
- Production build verified with Next webpack. Default Turbopack could not resolve
  the workspace's externally linked dependencies; this is a local setup limitation.
- Physical Android/iPhone online/offline acceptance of this repair is outstanding.
  Node/PGlite/IndexedDB checks are not physical-device acceptance.

## Release and acceptance

This branch is not a production release. Migration
`20261202034500_timestamp_exception_review.sql` is prepared, not applied.
Apply only with owner release authorization. Apply the additive migration before
releasing the app. Before migration, the review control stays hidden.

After release, use a disposable test company on physical Android and iPhone:
online punch pair; full offline pair plus app restart/reconnect; phone clock a
few seconds ahead; deliberate large clock error; repeated delivery and lost
response; legitimate manager review and audit; existing video/book capture,
verified uploads and playback. Confirm original finishing times and receipt
times separately. Do not simulate this with real employee/payroll entries.

Existing blocked originals require Try again after resolution. This branch does
not silently rearm all previously blocked punches. Keep the launch blocker open
until the release and physical-device checks pass.
