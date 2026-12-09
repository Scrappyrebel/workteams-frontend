-- Development candidate only: employee book-photo uploads were rejected by
-- the production inspection-photos owner/admin-only policy (HTTP 403/42501).
-- Do not apply this migration to production without owner authorization,
-- independent RLS testing, and confirmation that no active shift is affected.
-- Scope: authenticated employee may insert only a book-photo object for their
-- own existing time entry, in that entry's company folder.

create policy "inspection-photos upload if assigned member"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'inspection-photos'
  and (storage.foldername(name))[1] is not null
  and (storage.foldername(name))[2] is not null
  and (storage.foldername(name))[3] ~ '^book-[0-9a-f]{64}\\.(jpg|jpeg|png|webp)$'
  and exists (
    select 1
    from public.time_entries te
    join public.company_members cm
      on cm.id = te.member_id
     and cm.user_id = auth.uid()
     and cm.company_id = te.company_id
    where te.id = ((storage.foldername(name))[2])::uuid
      and te.company_id = ((storage.foldername(name))[1])::uuid
      and te.member_id = cm.id
  )
);
