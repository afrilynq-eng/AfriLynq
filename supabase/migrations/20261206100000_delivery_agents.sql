-- Delivery agents: self registration, verification, public profiles.
--
-- Until now a carrier existed because an admin typed one in. This opens the
-- door: a logistics firm finds the page, registers itself, and waits for a
-- person here to check its papers before anything appears in public.
--
-- Three things shape the schema.
--
-- 1. Verification is a state, not a flag.
--    "Approved" and "we have not looked yet" and "we looked and said no" and
--    "their insurance lapsed last week" are four different situations, and a
--    boolean collapses them into a lie. The badge is derived from the state
--    and from the insurance expiry together, so it cannot drift out of step
--    with either.
--
-- 2. Insurance has an expiry date that the platform acts on.
--    This is how the UK freight exchanges keep their members' cover current,
--    and it is the only mechanism that works: nobody re-reads certificates
--    voluntarily. A lapsed policy takes the agent out of public listings and
--    out of the picker without anyone noticing it happened.
--
-- 3. Depots carry coordinates.
--    "Nearest agent to the collection point" is the matching rule the meeting
--    asked for, and it needs a point on the earth, not a text address. A depot
--    without coordinates still works for everything else; it just cannot be
--    sorted by distance, so the form asks for them and the matcher tolerates
--    their absence.
--
-- Nothing here changes an existing column. Carriers created by an admin keep
-- working exactly as before, and are treated as verified.

-- ---------------------------------------------------------------------------
-- 1. What the public sees, and whether they see it at all
-- ---------------------------------------------------------------------------

alter table public.carriers
  -- Identity, as the registration form collects it.
  add column if not exists legal_name            text,
  add column if not exists country_code          char(2) references public.countries(code),
  add column if not exists registration_number   text,
  add column if not exists tax_id                text,
  add column if not exists trading_since         smallint,

  -- Licences. Which apply depends on the country and the modes they run, so
  -- every one of these is optional and the admin judges what is missing.
  add column if not exists freight_council_number text,
  add column if not exists customs_licence_number text,
  add column if not exists air_freight_number     text,
  add column if not exists trade_body             text,

  -- Insurance. The section we do not waive.
  add column if not exists insurer                text,
  add column if not exists insurance_policy_number text,
  add column if not exists liability_limit_minor  bigint,
  add column if not exists goods_in_transit_minor bigint,
  add column if not exists insurance_currency     char(3) references public.currencies(code),
  add column if not exists insurance_expires_on   date,
  add column if not exists trading_conditions     text,

  -- Capability, beyond the lanes already held in carrier_lanes.
  add column if not exists modes            text[] not null default '{}',
  add column if not exists chilled          boolean not null default false,
  add column if not exists will_not_carry   text,
  add column if not exists collection_notice_hours integer,
  add column if not exists transit_days_min smallint,
  add column if not exists transit_days_max smallint,

  -- Escalation.
  add column if not exists ops_contact_name  text,
  add column if not exists ops_contact_phone text,
  add column if not exists escalation_name   text,
  add column if not exists escalation_hours  text,

  -- The public profile.
  add column if not exists summary      text,
  add column if not exists logo_path    text,

  -- Where it stands with us.
  add column if not exists verification   text not null default 'verified',
  add column if not exists submitted_at   timestamptz,
  add column if not exists reviewed_at    timestamptz,
  add column if not exists reviewed_by    uuid references public.profiles(id),
  add column if not exists review_note    text,
  add column if not exists self_registered boolean not null default false;

comment on column public.carriers.verification is
  'draft, submitted, verified, rejected or suspended. Defaults to verified so '
  'that agents an admin entered by hand keep working. Anything that registers '
  'itself starts at draft.';
comment on column public.carriers.insurance_expires_on is
  'The platform acts on this date. Past it the agent drops out of public '
  'listings and out of the picker, with no human step.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'carriers_verification') then
    alter table public.carriers add constraint carriers_verification
      check (verification in ('draft', 'submitted', 'verified', 'rejected', 'suspended'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'carriers_transit_order') then
    alter table public.carriers add constraint carriers_transit_order
      check (transit_days_min is null or transit_days_max is null
             or transit_days_max >= transit_days_min);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'carriers_modes_known') then
    alter table public.carriers add constraint carriers_modes_known
      check (modes <@ array['air', 'sea', 'road']::text[]);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Depots
-- ---------------------------------------------------------------------------
-- The supplier delivers here, which is the meeting's decision that there is no
-- collection leg. Coordinates are what make "nearest" mean anything.

create table if not exists public.carrier_depots (
  id         uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.carriers(id) on delete cascade,

  label        text,
  address      text not null,
  city         text,
  country_code char(2) not null references public.countries(code),

  latitude   numeric(9, 6),
  longitude  numeric(9, 6),

  active     boolean not null default true,
  created_at timestamptz not null default now(),

  constraint carrier_depots_lat check (latitude is null or latitude between -90 and 90),
  constraint carrier_depots_lng check (longitude is null or longitude between -180 and 180)
);

create index if not exists carrier_depots_by_carrier
  on public.carrier_depots (carrier_id) where active;
create index if not exists carrier_depots_by_country
  on public.carrier_depots (country_code) where active;

-- ---------------------------------------------------------------------------
-- 3. Documents
-- ---------------------------------------------------------------------------

create table if not exists public.carrier_documents (
  id         uuid primary key default gen_random_uuid(),
  carrier_id uuid not null references public.carriers(id) on delete cascade,

  kind       text not null,
  storage_path text not null,
  file_name  text,
  expires_on date,

  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references public.profiles(id),

  constraint carrier_documents_kind check (kind in (
    'incorporation', 'insurance', 'regulator', 'tax_clearance', 'other'))
);

create index if not exists carrier_documents_by_carrier
  on public.carrier_documents (carrier_id, kind);

-- ---------------------------------------------------------------------------
-- 4. The badge, worked out rather than stored
-- ---------------------------------------------------------------------------
-- A stored flag drifts. Somebody verifies an agent, the insurance lapses six
-- months later, and the badge still says verified because nothing went back
-- to change it. Deriving it means that cannot happen.

create or replace function app.agent_is_listable(
  p_verification text,
  p_active boolean,
  p_insurance_expires_on date
) returns boolean
language sql immutable as $$
  select p_active
     and p_verification = 'verified'
     and (p_insurance_expires_on is null or p_insurance_expires_on >= current_date)
$$;

comment on function app.agent_is_listable(text, boolean, date) is
  'Whether an agent appears publicly and in the picker. A null expiry passes, '
  'for the agents an admin entered before insurance was collected; the '
  'registration form makes it required for everyone new.';

-- What the public may read. Deliberately narrow: no push secret, no policy
-- number, no tax id, no contact phone. Everything here is a thing a buyer
-- needs to choose an agent, and nothing more.
create or replace view public.delivery_agents_public
  with (security_invoker = true) as
  select
    c.id,
    c.slug,
    c.name,
    c.summary,
    c.logo_path,
    c.country_code,
    c.trading_since,
    c.modes,
    c.chilled,
    c.will_not_carry,
    c.collection_notice_hours,
    c.transit_days_min,
    c.transit_days_max,
    c.origin_countries,
    c.destination_countries,
    c.trading_conditions,
    -- The limit is shown; the policy number and insurer reference are not.
    c.insurer,
    c.liability_limit_minor,
    c.goods_in_transit_minor,
    c.insurance_currency,
    -- Whether they hold each credential, not the number itself.
    (c.freight_council_number is not null) as has_freight_council,
    (c.customs_licence_number is not null) as has_customs_licence,
    (c.air_freight_number is not null)     as has_air_freight,
    c.trade_body,
    c.reviewed_at as verified_at
  from public.carriers c
  where app.agent_is_listable(c.verification, c.active, c.insurance_expires_on);

-- Depots of listable agents, for the directory and the nearest-first picker.
create or replace view public.delivery_agent_depots_public
  with (security_invoker = true) as
  select d.id, d.carrier_id, d.label, d.city, d.country_code,
         d.latitude, d.longitude
  from public.carrier_depots d
  join public.carriers c on c.id = d.carrier_id
  where d.active
    and app.agent_is_listable(c.verification, c.active, c.insurance_expires_on);

-- ---------------------------------------------------------------------------
-- 5. Their record, counted rather than rated
-- ---------------------------------------------------------------------------
-- Stars on a marketplace with twelve shipments say nothing and are trivial to
-- game. A count of what actually happened is harder to argue with.

create or replace view public.delivery_agent_record
  with (security_invoker = true) as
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
  group by c.id;

-- ---------------------------------------------------------------------------
-- 6. Registering, and being reviewed
-- ---------------------------------------------------------------------------

-- A logistics firm signs up, gets a carrier row in draft, and is linked to it
-- as its first user. Runs as definer because the caller is a brand new account
-- with no rights to carriers at all.
create or replace function public.register_delivery_agent(
  p_name text,
  p_legal_name text,
  p_country_code char(2),
  p_registration_number text default null,
  p_ops_contact_name text default null,
  p_ops_contact_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
  v_slug text;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'A trading name is required';
  end if;
  -- One person acts for one agent, which carrier_users already enforces.
  if exists (select 1 from public.carrier_users where user_id = auth.uid()) then
    raise exception 'This account is already linked to a delivery agent';
  end if;

  v_slug := regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if exists (select 1 from public.carriers where slug = v_slug) then
    v_slug := v_slug || '-' || substr(gen_random_uuid()::text, 1, 6);
  end if;

  insert into public.carriers (
    name, slug, legal_name, country_code, registration_number,
    ops_contact_name, ops_contact_phone,
    verification, active, self_registered
  ) values (
    trim(p_name), v_slug, p_legal_name, p_country_code, p_registration_number,
    p_ops_contact_name, p_ops_contact_phone,
    -- Draft, and inactive, so a half-filled registration cannot appear
    -- anywhere until it has been submitted and reviewed.
    'draft', false, true
  )
  returning id into v_id;

  insert into public.carrier_users (carrier_id, user_id, role_title)
  values (v_id, auth.uid(), p_ops_contact_name);

  return v_id;
end;
$$;

-- Hand it to us for review. Checks the things that must be there before a
-- person spends time on it.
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
  v_id := app.carrier_id_for(auth.uid());
  if v_id is null then raise exception 'Not a delivery agent account'; end if;

  select * into v from public.carriers where id = v_id;
  if v.verification not in ('draft', 'rejected') then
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

-- Our side of it.
create or replace function public.review_delivery_agent(
  p_carrier_id uuid,
  p_decision text,          -- 'verified' | 'rejected' | 'suspended'
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Admins only';
  end if;
  if p_decision not in ('verified', 'rejected', 'suspended') then
    raise exception 'Unknown decision: %', p_decision;
  end if;

  update public.carriers
     set verification = p_decision,
         -- Approving is also what makes them usable. Rejecting or suspending
         -- takes them out of every listing and every picker at once.
         active = (p_decision = 'verified'),
         reviewed_at = now(),
         reviewed_by = auth.uid(),
         review_note = p_note
   where id = p_carrier_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Reading rules
-- ---------------------------------------------------------------------------

alter table public.carrier_depots    enable row level security;
alter table public.carrier_documents enable row level security;

-- A depot of a listed agent is public; an unlisted agent's is not. Their own
-- people and admins see theirs either way.
drop policy if exists carrier_depots_read on public.carrier_depots;
create policy carrier_depots_read on public.carrier_depots
  for select to authenticated
  using (
    app.is_platform_admin()
    or carrier_id = app.carrier_id_for(auth.uid())
    or exists (
      select 1 from public.carriers c
      where c.id = carrier_depots.carrier_id
        and app.agent_is_listable(c.verification, c.active, c.insurance_expires_on)
    )
  );

drop policy if exists carrier_depots_read_anon on public.carrier_depots;
create policy carrier_depots_read_anon on public.carrier_depots
  for select to anon
  using (
    exists (
      select 1 from public.carriers c
      where c.id = carrier_depots.carrier_id
        and app.agent_is_listable(c.verification, c.active, c.insurance_expires_on)
    )
  );

-- Documents are never public. Certificates carry policy numbers and signatures.
drop policy if exists carrier_documents_read on public.carrier_documents;
create policy carrier_documents_read on public.carrier_documents
  for select to authenticated
  using (
    app.is_platform_admin()
    or carrier_id = app.carrier_id_for(auth.uid())
  );

-- The carriers table itself gains a public read, but only through the view's
-- own filter: the directory has to work for a buyer who is not signed in.
drop policy if exists carriers_read_listed on public.carriers;
create policy carriers_read_listed on public.carriers
  for select to anon, authenticated
  using (app.agent_is_listable(verification, active, insurance_expires_on));

-- An agent reads and edits its own row while the registration is in progress.
drop policy if exists carriers_write_self on public.carriers;
create policy carriers_write_self on public.carriers
  for update to authenticated
  using (id = app.carrier_id_for(auth.uid()))
  with check (id = app.carrier_id_for(auth.uid()));

drop policy if exists carrier_depots_write_self on public.carrier_depots;
create policy carrier_depots_write_self on public.carrier_depots
  for all to authenticated
  using (carrier_id = app.carrier_id_for(auth.uid()))
  with check (carrier_id = app.carrier_id_for(auth.uid()));

drop policy if exists carrier_documents_write_self on public.carrier_documents;
create policy carrier_documents_write_self on public.carrier_documents
  for all to authenticated
  using (carrier_id = app.carrier_id_for(auth.uid()))
  with check (carrier_id = app.carrier_id_for(auth.uid()));

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------
-- The one column an agent must never write is verification: approving
-- themselves would make the whole review pointless. Postgres has no per-column
-- UPDATE check in a policy, so the grant does it: update is granted column by
-- column, and verification, active and the reviewed_* columns are left out.

revoke all on public.carriers from anon, authenticated;
grant select on public.carriers to anon, authenticated;
grant update (
  name, legal_name, country_code, registration_number, tax_id, trading_since,
  freight_council_number, customs_licence_number, air_freight_number, trade_body,
  insurer, insurance_policy_number, liability_limit_minor, goods_in_transit_minor,
  insurance_currency, insurance_expires_on, trading_conditions,
  modes, chilled, will_not_carry, collection_notice_hours,
  transit_days_min, transit_days_max,
  ops_contact_name, ops_contact_phone, escalation_name, escalation_hours,
  summary, logo_path, website, contact_email,
  origin_countries, destination_countries
) on public.carriers to authenticated;

revoke all on public.carrier_depots, public.carrier_documents from anon, authenticated;
grant select on public.carrier_depots to anon, authenticated;
grant insert, update, delete on public.carrier_depots to authenticated;
grant select, insert, update, delete on public.carrier_documents to authenticated;

revoke all on public.delivery_agents_public, public.delivery_agent_depots_public,
              public.delivery_agent_record
  from anon, authenticated;
grant select on public.delivery_agents_public, public.delivery_agent_depots_public,
                public.delivery_agent_record
  to anon, authenticated;

revoke all on function public.register_delivery_agent(text, text, char, text, text, text) from anon;
revoke all on function public.submit_delivery_agent() from anon;
revoke all on function public.review_delivery_agent(uuid, text, text) from anon;

grant execute on function public.register_delivery_agent(text, text, char, text, text, text) to authenticated;
grant execute on function public.submit_delivery_agent() to authenticated;
grant execute on function public.review_delivery_agent(uuid, text, text) to authenticated;
