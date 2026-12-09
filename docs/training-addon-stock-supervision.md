# Academy add-on: stock control and field supervision

Two national-default courses supplement the existing Academy catalog:

- **Inventory, Receiving & Equipment Accountability**: item/location/unit identity, stock counts and receiving, discrepancies, reorder planning, equipment handoff and verified records.
- **Janitorial Field Supervision & Service Handoffs**: scope and site readiness, handoffs, evidence-based coaching, repeat issues, inspection follow-up and escalation.

Each features eleven Academy steps, beginner/intermediate/advanced reading, a visual workflow, guided exercises, worked examples, simulations, twelve written-question variants and eight scenario-question variants (six and four independent groups), and a supervised practical checklist. Existing exam grading, practical/evidence submission, approval, certification and recertification workflows remain unchanged. Practice examples use fictional or explicitly authorized non-sensitive evidence only.

## Local verification

Run from the repository root:

```sh
node scripts/check-training-addon-stock-supervision.mjs
npm run build
```

The new regression test executes the SQL on a disposable database using the actual Academy table definitions. It verifies content coverage, variants, answer indices, practicals, and repeat execution with existing course and employee training history.

## Release boundary

`supabase/training_addon_stock_supervision.sql` is an optional insert-only catalog seed, not a migration. It requires the existing Academy schema (021) and separate owner/release approval before executing against an authorized environment. Validate against staging first, check course and assessment counts, and perform a signed-in trainee/manager acceptance run using test accounts. The seed preserves existing rows and identifiers, and does not modify access rules or employee history. Do not execute on production merely by merging this pull request.
