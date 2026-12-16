-- How the goods are going to move, chosen before the buyer pays.
--
-- From the meeting with Collins on 15 December, after his Temu parcel was
-- delayed and Temu told him the supplier would have to arrange another
-- carrier, which Temu would follow up but not perform. The worry he took
-- from it is the right one: a marketplace that arranges nothing is still
-- the party everybody shouts at when a consignment stops moving.
--
-- So an accepted quotation now asks one question before payment: who is
-- carrying this. Two answers.
--
--   1. An AfriLynq accredited agent, matched on route, mode and what they
--      will carry. Verified, insured, and inside the platform's cover.
--   2. A logistics company of the parties' own, named along with its ports
--      and its quoted transit time.
--
-- This REVERSES a decision from November, where AfriLynq appointed the
-- carrier itself and the system picked automatically. Worth knowing,
-- because anything written on that assumption now has to allow for a
-- buyer choosing.
--
-- The one field everything else rests on
-- --------------------------------------
-- Collins's fault rule for option 2 is that whoever put the outside
-- company forward carries the blame if it fails. That rule is only
-- enforceable if we know who put it forward, and the honest moment to
-- capture that is when it is entered, not six weeks later by reading a
-- conversation and inferring it.
--
-- So proposed_by_side is recorded at the time, by the system, from the
-- account doing the entering. It cannot be argued with afterwards, and it
-- means a dispute about an outside carrier is answerable from a stored
-- fact rather than from somebody's reading of a chat thread.
--
-- The messages still matter, for everything this does not cover. But they
-- should not be carrying the main question.

-- ---------------------------------------------------------------------------
-- 1. The choice
-- ---------------------------------------------------------------------------

create table if not exists public.order_delivery_choice (
  order_id  uuid primary key references public.orders(id) on delete cascade,

  kind      text not null,

  -- Option 1. An agent we have checked.
  carrier_id uuid references public.carriers(id) on delete restrict,

  -- Option 2. A company we have not, described by whoever brought them.
  outside_name              text,
  outside_origin_port       text,
  outside_destination_port  text,
  outside_transit_days      smallint,
  outside_contact           text,

  -- Who put the outside company forward. The whole liability model.
  -- Null for option 1, because AfriLynq put that agent forward.
  proposed_by_side  text,
  proposed_by       uuid references public.profiles(id) on delete set null,

  -- Who confirmed it, which is the buyer: they are the one paying.
  chosen_by   uuid references public.profiles(id) on delete set null,
  chosen_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint odc_kind check (kind in ('afrilynq', 'outside')),

  -- An AfriLynq delivery needs an agent and nothing else; an outside one
  -- needs a name and a side to answer for it, and must not claim an agent.
  constraint odc_shape check (
    (kind = 'afrilynq'
      and carrier_id is not null
      and outside_name is null
      and proposed_by_side is null)
    or
    (kind = 'outside'
      and carrier_id is null
      and outside_name is not null and btrim(outside_name) <> ''
      and proposed_by_side in ('buyer', 'supplier'))
  ),

  constraint odc_transit check (
    outside_transit_days is null
    or (outside_transit_days > 0 and outside_transit_days <= 365)
  )
);

comment on table public.order_delivery_choice is
  'Who is carrying an order, chosen before payment. One row per order. '
  'proposed_by_side is the liability record for an outside carrier and is '
  'written by the system from the caller, never supplied by the caller.';

comment on column public.order_delivery_choice.proposed_by_side is
  'Which side put the outside company forward, and therefore answers for '
  'it if it fails. Captured when entered rather than inferred later from '
  'a conversation.';

drop trigger if exists odc_touch on public.order_delivery_choice;
create trigger odc_touch
  before update on public.order_delivery_choice
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Which agents can actually take this order
-- ---------------------------------------------------------------------------
-- Matched rather than listed. An agent who does not run the route, will
-- not carry the goods, or has let their insurance lapse is not an option,
-- and showing them as one only produces a booking that has to be undone.

create or replace function public.agents_for_order(p_order_id uuid)
returns table (
  id            uuid,
  slug          text,
  name          text,
  modes         text[],
  chilled       boolean,
  transit_days  smallint,
  depot_country char(2)
)
language sql
stable
security definer
set search_path = public, app
as $$
  with o as (
    /*
      Orders carry a delivery country but no origin country, so the origin
      is the supplier's own country. That is where the goods are, and it
      is what the supplier registered against.
    */
    select
      ord.id,
      sup.country_code as origin_country,
      ord.delivery_country_code as destination_country
    from public.orders ord
    join public.companies sup on sup.id = ord.supplier_company_id
    where ord.id = p_order_id
      and app.order_side(ord.id) is not null
  )
  select distinct on (c.id)
    c.id, c.slug, c.name, c.modes, c.chilled,
    c.transit_days_min, d.country_code
  from o
  join public.carriers c on true
  left join public.carrier_depots d
    on d.carrier_id = c.id and d.active and d.country_code = o.origin_country
  where app.agent_is_listable(c.verification, c.active, c.insurance_expires_on)
    -- Collects where the goods are. A depot in the origin country is the
    -- strong signal; the registered origin list is the fallback for an
    -- agent who has not listed depots yet.
    and (d.id is not null or o.origin_country = any(c.origin_countries))
    -- And delivers where they are going.
    and o.destination_country = any(c.destination_countries)
  order by c.id, c.transit_days_min nulls last;
$$;

revoke all on function public.agents_for_order(uuid) from public, anon;
grant execute on function public.agents_for_order(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Making the choice
-- ---------------------------------------------------------------------------

create or replace function public.choose_afrilynq_agent(
  p_order_id   uuid,
  p_carrier_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if app.order_side(p_order_id) is null then
    raise exception 'That is not your order';
  end if;

  if not exists (select 1 from public.agents_for_order(p_order_id) a
                  where a.id = p_carrier_id) then
    raise exception 'That agent does not cover this route, or is not currently available';
  end if;

  insert into public.order_delivery_choice
    (order_id, kind, carrier_id, chosen_by)
  values (p_order_id, 'afrilynq', p_carrier_id, auth.uid())
  on conflict (order_id) do update
    set kind = 'afrilynq',
        carrier_id = excluded.carrier_id,
        outside_name = null,
        outside_origin_port = null,
        outside_destination_port = null,
        outside_transit_days = null,
        outside_contact = null,
        proposed_by_side = null,
        proposed_by = null,
        chosen_by = excluded.chosen_by;
end;
$$;

revoke all on function public.choose_afrilynq_agent(uuid, uuid) from public, anon;
grant execute on function public.choose_afrilynq_agent(uuid, uuid) to authenticated;

/*
  The outside option.

  proposed_by_side is worked out here from who is calling, and is not a
  parameter. A side that could nominate itself as the other one would be
  able to hand its own liability to the other party, which is the only
  thing this field exists to prevent.
*/
create or replace function public.choose_outside_carrier(
  p_order_id uuid,
  p_name     text,
  p_origin_port text default null,
  p_destination_port text default null,
  p_transit_days smallint default null,
  p_contact  text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_side text;
begin
  v_side := app.order_side(p_order_id);
  if v_side is null then
    raise exception 'That is not your order';
  end if;

  if p_name is null or btrim(p_name) = '' then
    raise exception 'Name the logistics company you are using';
  end if;

  insert into public.order_delivery_choice (
    order_id, kind, outside_name, outside_origin_port,
    outside_destination_port, outside_transit_days, outside_contact,
    proposed_by_side, proposed_by, chosen_by
  )
  values (
    p_order_id, 'outside', btrim(p_name),
    nullif(btrim(coalesce(p_origin_port, '')), ''),
    nullif(btrim(coalesce(p_destination_port, '')), ''),
    p_transit_days,
    nullif(btrim(coalesce(p_contact, '')), ''),
    v_side, auth.uid(), auth.uid()
  )
  on conflict (order_id) do update
    set kind = 'outside',
        carrier_id = null,
        outside_name = excluded.outside_name,
        outside_origin_port = excluded.outside_origin_port,
        outside_destination_port = excluded.outside_destination_port,
        outside_transit_days = excluded.outside_transit_days,
        outside_contact = excluded.outside_contact,
        -- Re-nominating transfers the liability to whoever did it, which
        -- is correct: the last person to put this carrier forward is the
        -- one standing behind it.
        proposed_by_side = excluded.proposed_by_side,
        proposed_by = excluded.proposed_by,
        chosen_by = excluded.chosen_by;
end;
$$;

revoke all on function public.choose_outside_carrier(uuid, text, text, text, smallint, text)
  from public, anon;
grant execute on function public.choose_outside_carrier(uuid, text, text, text, smallint, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Who answers for the carrier
-- ---------------------------------------------------------------------------
-- One place that says it, so the order page, the dispute screen and the
-- admin all give the same answer. Returns the side, not a verdict: whether
-- this particular failure is the carrier's problem is a separate question
-- that the fault table answers.

create or replace function public.carrier_answerable_side(p_order_id uuid)
returns table (
  kind       text,
  side       text,
  carrier    text,
  note       text
)
language sql
stable
security definer
set search_path = public, app
as $$
  select
    c.kind,
    c.proposed_by_side,
    coalesce(ca.name, c.outside_name),
    case
      when c.kind = 'afrilynq' then
        'AfriLynq put this agent forward. They are verified and insured, '
        || 'and a failure on their side is covered by the platform.'
      when c.proposed_by_side = 'buyer' then
        'The buyer chose this logistics company. AfriLynq has not checked '
        || 'them and does not hold their insurance, so a failure by them '
        || 'is the buyer''s to pursue.'
      else
        'The supplier put this logistics company forward. AfriLynq has not '
        || 'checked them and does not hold their insurance, so a failure '
        || 'by them is the supplier''s to answer for.'
    end
  from public.order_delivery_choice c
  left join public.carriers ca on ca.id = c.carrier_id
  where c.order_id = p_order_id
    and (app.order_side(p_order_id) is not null or app.is_platform_admin());
$$;

revoke all on function public.carrier_answerable_side(uuid) from public, anon;
grant execute on function public.carrier_answerable_side(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reading rules
-- ---------------------------------------------------------------------------

alter table public.order_delivery_choice enable row level security;

drop policy if exists odc_party_read on public.order_delivery_choice;
create policy odc_party_read on public.order_delivery_choice
  for select to authenticated
  using (app.order_side(order_id) is not null or app.is_platform_admin());

-- Writes go through the two functions above, never straight at the table.
-- A party that could update this row directly could rewrite
-- proposed_by_side, which is the one field nobody may edit after the fact.
drop policy if exists odc_admin_all on public.order_delivery_choice;
create policy odc_admin_all on public.order_delivery_choice
  for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

revoke all on public.order_delivery_choice from anon, authenticated;
grant select on public.order_delivery_choice to authenticated;
