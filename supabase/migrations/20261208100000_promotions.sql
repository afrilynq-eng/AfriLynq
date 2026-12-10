-- Paid placement, and "Fresh on AfriLynq".
--
-- A supplier pays to have one of their listings shown in a placement for a
-- stretch of days. Buyers pay nothing and are never asked to: the whole
-- point of the strip is that a buyer wants to look at it.
--
-- Three decisions shape everything below.
--
-- 1. Paid placement is not products.is_featured.
--
--    That column already exists and is an editorial choice an administrator
--    makes. Reusing it for paid slots would make the two indistinguishable
--    a week later, and the one thing a paid placement must be is
--    identifiable as paid. Advertising that reads as editorial is against
--    the UK advertising code, and AfriLynq's buyers are in the UK. So this
--    is a separate table, and the strip labels itself.
--
-- 2. No payment provider is live yet, so money is confirmed by hand.
--
--    This is not a placeholder. "The supplier asks, we invoice, we confirm
--    the transfer, the slot goes live" is how most of this trade already
--    works, and it is a process that can run on Monday. When a provider is
--    connected it fills in the same two columns and the rest is unchanged.
--    What matters is that nothing can mark itself paid: see the grants.
--
-- 3. Whether a promotion is live is derived, never stored.
--
--    Same reasoning as the delivery agent badge. A stored "is_live" needs
--    something to come along and switch it off at midnight, and the day
--    that job fails a supplier is either paying for nothing or getting a
--    placement free.

-- ---------------------------------------------------------------------------
-- 1. What can be bought
-- ---------------------------------------------------------------------------

create table if not exists public.promotion_plans (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  blurb       text,

  -- Where it appears. Read by the site when it asks what to show.
  placement   text not null,

  days        smallint not null,
  price_minor bigint not null,
  currency    char(3) not null references public.currencies(code),

  -- How many suppliers can hold this placement at once. A strip of four
  -- that sells five is a strip that has stopped being worth buying.
  slots       smallint not null default 4,

  active      boolean not null default true,
  sort_order  smallint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint promotion_plans_placement_known
    check (placement in ('fresh', 'category_top')),
  constraint promotion_plans_days_sane check (days between 1 and 90),
  constraint promotion_plans_price_sane check (price_minor >= 0),
  constraint promotion_plans_slots_sane check (slots between 1 and 50)
);

comment on table public.promotion_plans is
  'The placements a supplier can buy. Priced per run rather than per click '
  'or per impression: a supplier can work out what they are paying before '
  'they pay it, which matters more here than clever pricing.';

drop trigger if exists promotion_plans_touch on public.promotion_plans;
create trigger promotion_plans_touch
  before update on public.promotion_plans
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 2. What somebody has bought
-- ---------------------------------------------------------------------------

create table if not exists public.promotions (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  plan_id     uuid not null references public.promotion_plans(id) on delete restrict,

  -- Copied from the plan at the moment of asking, not read through it.
  -- A price change next month must not silently rewrite what somebody
  -- already agreed to pay.
  placement     text not null,
  price_minor   bigint not null,
  currency      char(3) not null references public.currencies(code),

  status      text not null default 'requested',

  -- Null until the dates are settled, which happens when it is paid.
  starts_on   date,
  ends_on     date,

  -- How the money arrived. 'manual' is a transfer somebody checked; a
  -- provider name goes here once one is connected.
  paid_via    text,
  payment_ref text,
  paid_at     timestamptz,

  -- Why it was turned down or stopped. The supplier reads this.
  admin_note  text,

  requested_by uuid references public.profiles(id),
  reviewed_by  uuid references public.profiles(id),
  reviewed_at  timestamptz,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint promotions_status_known check (
    status in ('requested', 'awaiting_payment', 'paid', 'declined', 'cancelled')
  ),
  constraint promotions_dates_ordered check (
    starts_on is null or ends_on is null or ends_on >= starts_on
  ),
  constraint promotions_paid_has_dates check (
    status <> 'paid' or (starts_on is not null and ends_on is not null)
  ),
  constraint promotions_placement_known
    check (placement in ('fresh', 'category_top'))
);

comment on table public.promotions is
  'One supplier buying one placement for one listing. status is how far '
  'through the process it is; whether it is on screen right now is derived '
  'from the dates by app.promotion_is_live.';

create index if not exists promotions_company_idx
  on public.promotions (company_id, created_at desc);

create index if not exists promotions_live_idx
  on public.promotions (placement, starts_on, ends_on)
  where status = 'paid';

drop trigger if exists promotions_touch on public.promotions;
create trigger promotions_touch
  before update on public.promotions
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Is it on screen
-- ---------------------------------------------------------------------------
-- Derived from paid plus the dates, so nothing has to run at midnight to
-- start or stop a placement. A stored flag would need a job, and the day
-- that job failed somebody would be paying for a slot nobody can see.

create or replace function app.promotion_is_live(
  p_status text, p_starts_on date, p_ends_on date
) returns boolean language sql immutable as $$
  select p_status = 'paid'
     and p_starts_on is not null
     and p_ends_on is not null
     and current_date between p_starts_on and p_ends_on
$$;

-- ---------------------------------------------------------------------------
-- 4. Is there room
-- ---------------------------------------------------------------------------
-- A placement sells a fixed number of slots. Counting promotions that merely
-- overlap the requested window would refuse bookings that actually fit,
-- because two runs can overlap each other without the strip ever being
-- full on any single day. So this walks the days and asks the real
-- question: on the busiest day in this window, how many are already sold?
--
-- Windows are capped at 90 days by the plan constraint, so the series is
-- small.

create or replace function app.placement_busiest_day(
  p_placement text,
  p_starts_on date,
  p_ends_on   date,
  p_ignore_id uuid default null
) returns integer
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(max(taken), 0)::int
  from (
    select d.day, count(p.id) as taken
    from generate_series(p_starts_on, p_ends_on, interval '1 day') as d(day)
    left join public.promotions p
      on p.placement = p_placement
     and p.status = 'paid'
     and (p_ignore_id is null or p.id <> p_ignore_id)
     and d.day::date between p.starts_on and p.ends_on
    group by d.day
  ) per_day;
$$;

create or replace function public.placement_has_room(
  p_placement text,
  p_starts_on date,
  p_ends_on   date
) returns boolean
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_slots int;
begin
  select max(slots) into v_slots
    from public.promotion_plans
   where placement = p_placement and active;

  if v_slots is null then return false; end if;

  return app.placement_busiest_day(p_placement, p_starts_on, p_ends_on) < v_slots;
end;
$$;

grant execute on function public.placement_has_room(text, date, date)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Asking for a placement
-- ---------------------------------------------------------------------------
-- A supplier can create a request and cancel their own. They cannot set the
-- price, the dates, the status, or anything to do with payment. Those are
-- not in any grant below, which is what makes it true rather than a rule
-- written down somewhere.

create or replace function public.request_promotion(
  p_product_id uuid,
  p_plan_id    uuid,
  p_preferred_start date default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_company uuid;
  v_plan    public.promotion_plans%rowtype;
  v_id      uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to promote a listing';
  end if;

  -- The listing has to be theirs, and it has to be one a buyer can
  -- actually open. Paying to point people at a draft helps nobody.
  select p.company_id into v_company
    from public.products p
   where p.id = p_product_id
     and p.company_id in (select app.company_ids_for(auth.uid()))
     and p.status = 'active';

  if v_company is null then
    raise exception 'That listing is not one of yours, or it is not live yet';
  end if;

  select * into v_plan from public.promotion_plans
   where id = p_plan_id and active;
  if not found then
    raise exception 'That plan is not available';
  end if;

  -- One request at a time per listing. Otherwise a supplier clicking twice
  -- ends up with two invoices for the same slot.
  if exists (
    select 1 from public.promotions
    where product_id = p_product_id
      and status in ('requested', 'awaiting_payment')
  ) then
    raise exception 'There is already a request waiting on this listing';
  end if;

  if exists (
    select 1 from public.promotions
    where product_id = p_product_id
      and app.promotion_is_live(status, starts_on, ends_on)
  ) then
    raise exception 'This listing is already being promoted';
  end if;

  insert into public.promotions (
    company_id, product_id, plan_id, placement,
    price_minor, currency, status, starts_on, requested_by
  )
  values (
    v_company, p_product_id, p_plan_id, v_plan.placement,
    v_plan.price_minor, v_plan.currency, 'requested',
    -- A preference, not a booking. The dates are only fixed on payment,
    -- because until then the slot is not held.
    greatest(p_preferred_start, current_date),
    auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.request_promotion(uuid, uuid, date) from anon;
grant execute on function public.request_promotion(uuid, uuid, date) to authenticated;

create or replace function public.cancel_promotion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to change a promotion';
  end if;

  -- Only before money has changed hands. Cancelling something already paid
  -- for is a refund, and a refund is a conversation rather than a button.
  update public.promotions
     set status = 'cancelled'
   where id = p_id
     and company_id in (select app.company_ids_for(auth.uid()))
     and status in ('requested', 'awaiting_payment');

  if not found then
    raise exception 'That promotion cannot be cancelled from here';
  end if;
end;
$$;

revoke all on function public.cancel_promotion(uuid) from anon;
grant execute on function public.cancel_promotion(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Taking the money, and putting it live
-- ---------------------------------------------------------------------------
-- Admin only, and the only route to status 'paid'. Nothing a supplier can
-- call touches payment columns, so there is no path from the public side of
-- the site to a free placement.
--
-- The room check runs here rather than when the slot is requested, because
-- this is the moment the slot is actually taken. Checking earlier would
-- mean holding slots for requests that were never paid.

create or replace function public.settle_promotion(
  p_id          uuid,
  p_decision    text,              -- 'awaiting_payment', 'paid', 'declined'
  p_starts_on   date default null,
  p_paid_via    text default null,
  p_payment_ref text default null,
  p_note        text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v public.promotions%rowtype;
  v_days smallint;
  v_start date;
  v_end   date;
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can settle a promotion';
  end if;

  if p_decision not in ('awaiting_payment', 'paid', 'declined') then
    raise exception 'Unknown decision';
  end if;

  select * into v from public.promotions where id = p_id;
  if not found then raise exception 'No such promotion'; end if;

  if v.status in ('paid', 'cancelled') then
    raise exception 'This promotion has already been settled';
  end if;

  if p_decision = 'declined' then
    if p_note is null or btrim(p_note) = '' then
      raise exception 'Say why, so the supplier has something to act on';
    end if;
    update public.promotions
       set status = 'declined', admin_note = p_note,
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_id;
    return;
  end if;

  if p_decision = 'awaiting_payment' then
    update public.promotions
       set status = 'awaiting_payment', admin_note = p_note,
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_id;
    return;
  end if;

  -- Paid. Work out the run from the plan and check the strip has room for
  -- it before anything is committed.
  select days into v_days from public.promotion_plans where id = v.plan_id;

  v_start := greatest(coalesce(p_starts_on, v.starts_on, current_date), current_date);
  v_end   := v_start + (v_days - 1);

  if not public.placement_has_room(v.placement, v_start, v_end) then
    raise exception 'That placement is full for those dates';
  end if;

  update public.promotions
     set status = 'paid',
         starts_on = v_start,
         ends_on = v_end,
         paid_via = coalesce(p_paid_via, 'manual'),
         payment_ref = p_payment_ref,
         paid_at = now(),
         admin_note = p_note,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_id;
end;
$$;

revoke all on function public.settle_promotion(uuid, text, date, text, text, text)
  from anon, authenticated;
grant execute on function public.settle_promotion(uuid, text, date, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Reading rules
-- ---------------------------------------------------------------------------

alter table public.promotion_plans enable row level security;
alter table public.promotions enable row level security;

-- The price list is public. A supplier deciding whether this is worth it
-- should not have to sign in to find out what it costs.
drop policy if exists promotion_plans_read on public.promotion_plans;
create policy promotion_plans_read on public.promotion_plans
  for select to anon, authenticated
  using (active);

drop policy if exists promotion_plans_admin on public.promotion_plans;
create policy promotion_plans_admin on public.promotion_plans
  for all to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

-- Your own promotions, and an administrator's view of all of them. A rival
-- supplier cannot see what anyone else is paying or when their run ends,
-- which would otherwise be a straightforward way to outbid them.
drop policy if exists promotions_own on public.promotions;
create policy promotions_own on public.promotions
  for select to authenticated
  using (company_id in (select app.company_ids_for(auth.uid())));

drop policy if exists promotions_admin on public.promotions;
create policy promotions_admin on public.promotions
  for all to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

revoke all on public.promotions from anon, authenticated;
revoke all on public.promotion_plans from anon, authenticated;
grant select on public.promotion_plans to anon, authenticated;
-- Select only. Everything a supplier does goes through the functions above,
-- so there is no grant that would let one write its own status or price.
grant select on public.promotions to authenticated;

-- ---------------------------------------------------------------------------
-- 8. What the strip shows
-- ---------------------------------------------------------------------------
-- Runs as owner with the conditions written out, because the reader is
-- usually a signed out visitor who has no rights over promotions at all and
-- should not need any: what leaves here is a listing that is already public
-- plus the fact that its place on the page was paid for.

create or replace view public.promoted_listings as
  select
    pr.id            as promotion_id,
    pr.placement,
    pr.product_id,
    pr.ends_on,
    p.slug           as product_slug,
    p.name           as product_name,
    p.summary        as product_summary,
    p.category_id,
    p.origin_country_code,
    p.price_currency,
    p.price_min_minor,
    p.price_max_minor,
    p.price_is_public,
    c.id             as company_id,
    c.slug           as company_slug,
    coalesce(nullif(c.trading_name, ''), c.legal_name) as company_name,
    c.country_code   as company_country
  from public.promotions pr
  join public.products  p on p.id = pr.product_id
  join public.companies c on c.id = pr.company_id
  where app.promotion_is_live(pr.status, pr.starts_on, pr.ends_on)
    -- A placement never drags a listing onto the page that would not be
    -- there anyway. If the supplier is unlisted or the listing is pulled,
    -- the slot goes dark, paid for or not.
    and p.status = 'active'
    and c.verification_status = 'verified'
    and c.is_listed;

comment on view public.promoted_listings is
  'Listings currently holding a paid placement. Carries no price paid and '
  'no supplier contact: it exists to draw a strip. Anything shown from it '
  'must be labelled as paid placement, which is both honest and what the '
  'UK advertising code requires.';

revoke all on public.promoted_listings from anon, authenticated;
grant select on public.promoted_listings to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. Opening prices
-- ---------------------------------------------------------------------------
-- Starting figures so the page is not empty on day one. An administrator
-- can change them, and Collins should set them properly before launch.

insert into public.promotion_plans (slug, name, blurb, placement, days, price_minor, currency, slots, sort_order)
values
  ('fresh-7',  'Fresh on AfriLynq, one week',
   'Your listing in the Fresh strip on the marketplace for seven days.',
   'fresh', 7, 4900, 'GBP', 4, 1),
  ('fresh-30', 'Fresh on AfriLynq, one month',
   'Thirty days in the Fresh strip. Works out cheaper per day than a week.',
   'fresh', 30, 14900, 'GBP', 4, 2),
  ('category-14', 'Top of your category, two weeks',
   'First in the list when a buyer browses your category.',
   'category_top', 14, 7900, 'GBP', 3, 3)
on conflict (slug) do nothing;
