-- Delivery agents: the access a registration needs before it is live.
--
-- 20261206100000 added the schema. Deploying it exposed a hole that only
-- shows up against the real database: app.carrier_id_for() requires the
-- carrier row to be active, because it was written for the job portal, where
-- an inactive carrier must not be able to touch a shipment. A registration
-- that has just been submitted is inactive by design. So every policy and
-- function that identified an agent by carrier_id_for() got null, and the
-- agent could not edit its own registration, add a depot, upload a
-- certificate or submit. The flow could not complete at all.
--
-- The fix is a second helper rather than a change to the first. Two
-- different questions are being asked and they have different answers:
--
--   app.carrier_id_for  -- may this account work jobs?        (live only)
--   app.agent_id_for    -- whose registration is this?        (any state)
--
-- Collapsing them would let a suspended agent back into the job portal,
-- which is the one thing suspension is for.
--
-- This migration also fixes delivery_agent_record, which was built with
-- security_invoker and therefore counted only the shipments the reader
-- could already see. For a buyer reading a public profile that is none, so
-- every agent showed nothing delivered. It now runs as owner with the
-- filter written out in full.
--
-- And it adds the two storage buckets the registration form writes to.

-- ---------------------------------------------------------------------------
-- 1. Who an account is registering for
-- ---------------------------------------------------------------------------

create or replace function app.agent_id_for(uid uuid default auth.uid())
returns uuid
language sql
security definer
set search_path = public, app
stable
as $$
  select cu.carrier_id
  from public.carrier_users cu
  where cu.user_id = uid and cu.active
  limit 1;
$$;

comment on function app.agent_id_for(uuid) is
  'The delivery agent this account administers, whatever state the '
  'registration is in. Use for the registration itself. Use '
  'app.carrier_id_for for anything touching a live job: that one requires '
  'the agent to be active, which is what suspension turns off.';

revoke all on function app.agent_id_for(uuid) from anon;
grant execute on function app.agent_id_for(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The policies that identify an agent by its registration
-- ---------------------------------------------------------------------------
-- Same shape as before, reading agent_id_for instead.

drop policy if exists carriers_write_self on public.carriers;
create policy carriers_write_self on public.carriers
  for update to authenticated
  using (id = app.agent_id_for(auth.uid()))
  with check (id = app.agent_id_for(auth.uid()));

-- Their own row stays readable while it is still a draft. carriers_read_self
-- used carrier_id_for, so an agent could not see what it had just typed.
drop policy if exists carriers_read_self on public.carriers;
create policy carriers_read_self on public.carriers
  for select to authenticated
  using (id = app.agent_id_for(auth.uid()));

drop policy if exists carrier_depots_write_self on public.carrier_depots;
create policy carrier_depots_write_self on public.carrier_depots
  for all to authenticated
  using (carrier_id = app.agent_id_for(auth.uid()))
  with check (carrier_id = app.agent_id_for(auth.uid()));

drop policy if exists carrier_documents_write_self on public.carrier_documents;
create policy carrier_documents_write_self on public.carrier_documents
  for all to authenticated
  using (carrier_id = app.agent_id_for(auth.uid()))
  with check (carrier_id = app.agent_id_for(auth.uid()));

drop policy if exists carrier_depots_read on public.carrier_depots;
create policy carrier_depots_read on public.carrier_depots
  for select to authenticated
  using (
    app.is_platform_admin()
    or carrier_id = app.agent_id_for(auth.uid())
    or exists (
      select 1 from public.carriers c
      where c.id = carrier_depots.carrier_id
        and app.agent_is_listable(c.verification, c.active, c.insurance_expires_on)
    )
  );

drop policy if exists carrier_documents_read on public.carrier_documents;
create policy carrier_documents_read on public.carrier_documents
  for select to authenticated
  using (
    app.is_platform_admin()
    or carrier_id = app.agent_id_for(auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 3. Submitting
-- ---------------------------------------------------------------------------
-- Unchanged except for the helper and one addition: a suspended agent may
-- put itself forward again. Suspension is usually a lapsed certificate, and
-- the fix for that is to upload the new one and ask us to look again.

create or replace function public.submit_delivery_agent()
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
  v public.carriers%rowtype;
begin
  v_id := app.agent_id_for(auth.uid());
  if v_id is null then raise exception 'Not a delivery agent account'; end if;

  select * into v from public.carriers where id = v_id;
  if v.verification not in ('draft', 'rejected', 'suspended') then
    raise exception 'This registration has already been submitted';
  end if;

  if v.legal_name is null or v.country_code is null then
    raise exception 'The company section is incomplete';
  end if;
  if v.insurer is null or v.liability_limit_minor is null
     or v.insurance_expires_on is null then
    raise exception 'Insurance details are required';
  end if;
  if v.insurance_expires_on < current_date then
    raise exception 'That insurance policy has already expired';
  end if;
  if coalesce(array_length(v.modes, 1), 0) = 0 then
    raise exception 'Say which modes you run';
  end if;
  if not exists (select 1 from public.carrier_depots where carrier_id = v_id and active) then
    raise exception 'At least one depot address is required';
  end if;
  if not exists (
    select 1 from public.carrier_documents
    where carrier_id = v_id and kind = 'insurance'
  ) then
    raise exception 'Upload the insurance certificate';
  end if;

  update public.carriers
     set verification = 'submitted', submitted_at = now(), review_note = null
   where id = v_id;
end;
$$;

revoke all on function public.submit_delivery_agent() from anon;
grant execute on function public.submit_delivery_agent() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The record, counted for the person reading it
-- ---------------------------------------------------------------------------
-- security_invoker was wrong here. The counts exist so that a buyer can see
-- what an agent has actually done, and a buyer cannot read shipments, so
-- every number came out zero. Running as owner and naming the rows that may
-- be counted does the job the view was for.
--
-- What leaves the database is three integers per listed agent. No shipment,
-- no order, no party, no money.

drop view if exists public.delivery_agent_record;

create view public.delivery_agent_record as
  select
    c.id as carrier_id,
    count(s.id) filter (where s.status = 'delivered')          as jobs_delivered,
    count(s.id) filter (where s.status not in ('delivered', 'cancelled')) as jobs_live,
    count(s.id) filter (
      where s.status = 'delivered'
        and s.expected_delivery is not null
        and s.delivered_at::date <= s.expected_delivery
    ) as delivered_on_time
  from public.carriers c
  left join public.shipments s on s.carrier_id = c.id
  where app.agent_is_listable(c.verification, c.active, c.insurance_expires_on)
     or c.id = app.agent_id_for(auth.uid())
     or app.is_platform_admin()
  group by c.id;

comment on view public.delivery_agent_record is
  'Counts only, for listed agents, plus your own registration and anything '
  'an admin asks for. Runs as owner on purpose: the reader is usually a '
  'buyer choosing an agent, who has no rights over shipments at all.';

revoke all on public.delivery_agent_record from anon, authenticated;
grant select on public.delivery_agent_record to anon, authenticated;

-- agent_id_for is security definer and not granted to anon, so an anonymous
-- read of the view above would fail on permission rather than return the
-- public rows. Give anon the execute right; the function returns null for a
-- caller with no auth.uid(), which is the answer it should give.
grant execute on function app.agent_id_for(uuid) to anon;

-- ---------------------------------------------------------------------------
-- 5. Where the certificates go
-- ---------------------------------------------------------------------------
-- Same two-bucket split as companies: logos public and cached, certificates
-- private and read through a signed URL. The company buckets cannot be
-- reused because their policies check company membership, and an agent is
-- not a company.
--
-- Path convention, as elsewhere: {carrier_id}/{rest}. The first segment is
-- what the policies check, so do not deviate from it.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('agent-public', 'agent-public', true, 2097152,
   array['image/jpeg','image/png','image/webp','image/avif','image/svg+xml']),
  ('agent-documents', 'agent-documents', false, 10485760,
   array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create or replace function app.path_carrier_id(object_name text)
returns uuid
language plpgsql
immutable
as $$
declare
  first_segment text;
begin
  first_segment := split_part(object_name, '/', 1);
  if first_segment ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return first_segment::uuid;
  end if;
  return null;
end;
$$;

grant execute on function app.path_carrier_id(text) to authenticated, anon;

-- Logos: anyone reads, the agent writes its own folder and nobody else's.
drop policy if exists storage_agent_public_read on storage.objects;
create policy storage_agent_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'agent-public');

drop policy if exists storage_agent_public_write on storage.objects;
create policy storage_agent_public_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'agent-public'
    and app.path_carrier_id(name) is not null
    and app.path_carrier_id(name) = app.agent_id_for(auth.uid())
  );

drop policy if exists storage_agent_public_update on storage.objects;
create policy storage_agent_public_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'agent-public'
    and app.path_carrier_id(name) = app.agent_id_for(auth.uid())
  );

drop policy if exists storage_agent_public_delete on storage.objects;
create policy storage_agent_public_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'agent-public'
    and app.path_carrier_id(name) = app.agent_id_for(auth.uid())
  );

-- Certificates: the agent and an admin, nobody else. A rival logistics
-- company holding the anon key gets nothing.
drop policy if exists storage_agent_documents_read on storage.objects;
create policy storage_agent_documents_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'agent-documents'
    and (
      app.is_platform_admin()
      or app.path_carrier_id(name) = app.agent_id_for(auth.uid())
    )
  );

drop policy if exists storage_agent_documents_write on storage.objects;
create policy storage_agent_documents_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'agent-documents'
    and app.path_carrier_id(name) is not null
    and app.path_carrier_id(name) = app.agent_id_for(auth.uid())
  );

drop policy if exists storage_agent_documents_delete on storage.objects;
create policy storage_agent_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'agent-documents'
    and app.path_carrier_id(name) = app.agent_id_for(auth.uid())
  );
