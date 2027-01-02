-- Customers (CRM) — stable write identity for save reconciliation.
-- HELD FOR REVIEW with the rest of the CRM corrections: not applied
-- to production until reviewed.
--
-- A note or follow-up save whose answer never comes back (network
-- drop after the server committed) can only be reconciled safely if
-- the write carries a stable unique identity of its own. Matching on
-- the note's text and a time window is NOT proof — an older identical
-- note would look the same. Each save attempt now generates a
-- write_token (a UUID) and sends it with the row; reconciliation
-- looks the token up exactly, and the unique indexes below make a
-- doubled write impossible at the database level too.

alter table public.customer_notes add column if not exists write_token uuid;
alter table public.customer_followups add column if not exists write_token uuid;

create unique index if not exists customer_notes_write_token_key
  on public.customer_notes (write_token) where write_token is not null;
create unique index if not exists customer_followups_write_token_key
  on public.customer_followups (write_token) where write_token is not null;
