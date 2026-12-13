-- VAT on what AfriLynq charges.
--
-- READ THIS BEFORE CHANGING ANY OF IT.
--
-- The single assumption everything below rests on:
--
--   AfriLynq is an AGENT, not a principal. It charges VAT on its own fees
--   (commission, service charge, paid placements) and not on the value of
--   the goods moving between a supplier and a buyer.
--
-- That is the ordinary shape of a marketplace, it matches how the business
-- already describes itself (7 percent from the trade, 10 percent from the
-- delivery agent), and it is the lower exposure by a long way: as principal,
-- AfriLynq would be accounting for VAT on the full goods value of every
-- order rather than on its cut.
--
-- It is also a determination an accountant has to confirm, not a developer.
-- So the model is a setting rather than a hard-coded truth: vat_settings
-- carries `supply_basis`, and if the answer comes back "principal" the
-- engine below is where that gets handled, without unpicking the schema.
--
-- What is implemented, and why:
--
-- 1. Nothing is charged until AfriLynq is registered. A business below the
--    registration threshold must not add VAT to an invoice, and doing so is
--    a real problem rather than a rounding error. is_registered defaults to
--    false, so the platform starts correct and Collins turns it on with his
--    registration number the day it arrives.
--
-- 2. Place of supply decides the rate, not the currency or the office.
--    For services between businesses the general rule puts the supply where
--    the customer belongs. A UK buyer pays UK VAT on our fee. A Nigerian
--    supplier is outside the scope of UK VAT, and their invoice should say
--    so rather than silently showing zero, which reads like a mistake.
--
-- 3. Rates carry dates. VAT rates change, and an invoice raised last year
--    must still show the rate that applied then. A single number in a
--    column would quietly rewrite history the day it was edited.

-- ---------------------------------------------------------------------------
-- 1. Are we registered, and as what
-- ---------------------------------------------------------------------------

create table if not exists public.vat_settings (
  id                smallint primary key default 1,

  is_registered     boolean not null default false,
  vat_number        text,
  -- Where AfriLynq itself belongs. Drives which country's rules apply.
  home_country      char(2) not null default 'GB',
  registered_from   date,

  -- 'agent'     charge VAT on our own fees only
  -- 'principal' charge VAT on the goods as well
  -- Only an accountant changes this, and changing it is not a small thing.
  supply_basis      text not null default 'agent',

  -- Shown on invoices under the VAT line, in AfriLynq's own words.
  invoice_note      text,

  updated_at        timestamptz not null default now(),

  constraint vat_settings_singleton check (id = 1),
  constraint vat_settings_basis check (supply_basis in ('agent', 'principal')),
  -- Registered means there is a number. A registered business with no
  -- number on its invoices is issuing invalid invoices.
  constraint vat_settings_number_when_registered check (
    not is_registered or (vat_number is not null and btrim(vat_number) <> '')
  )
);

comment on table public.vat_settings is
  'Whether AfriLynq is VAT registered and on what basis. One row. Starts '
  'unregistered, which is the correct state for a business that has not '
  'registered: adding VAT to an invoice without a registration number is a '
  'real problem, not a cosmetic one.';

insert into public.vat_settings (id) values (1) on conflict (id) do nothing;

drop trigger if exists vat_settings_touch on public.vat_settings;
create trigger vat_settings_touch
  before update on public.vat_settings
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Rates, with the dates they applied
-- ---------------------------------------------------------------------------

create table if not exists public.vat_rates (
  id          uuid primary key default gen_random_uuid(),
  country     char(2) not null default 'GB',
  code        text not null,
  percent     numeric(5,2) not null,
  valid_from  date not null,
  valid_to    date,

  constraint vat_rates_code check (code in ('standard', 'reduced', 'zero')),
  constraint vat_rates_percent_sane check (percent >= 0 and percent <= 100),
  constraint vat_rates_dates check (valid_to is null or valid_to > valid_from)
);

create unique index if not exists vat_rates_current_idx
  on public.vat_rates (country, code) where valid_to is null;

comment on table public.vat_rates is
  'VAT rates by date. An invoice raised last year has to keep showing the '
  'rate that applied then, which a single column could not do.';

-- The UK rates as they stand. Dated from well before AfriLynq so that any
-- historic figure resolves, and left open ended because nobody knows when
-- they next change.
insert into public.vat_rates (country, code, percent, valid_from)
values
  ('GB', 'standard', 20.00, '2011-01-04'),
  ('GB', 'reduced',   5.00, '2011-01-04'),
  ('GB', 'zero',      0.00, '2011-01-04')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 3. What rate applies to this customer
-- ---------------------------------------------------------------------------
-- Place of supply for business to business services is where the customer
-- belongs. That is the whole of the logic below, and it is worth stating
-- plainly because the answer is counter-intuitive: most of AfriLynq's
-- suppliers are outside the UK, so most supplier commission carries no UK
-- VAT at all.
--
-- The treatment is returned alongside the rate so an invoice can say which
-- of the three situations it is in. "0%" on its own looks like a mistake;
-- "outside the scope of UK VAT" is an explanation.

create or replace function app.vat_treatment(
  p_customer_country  char(2),
  p_customer_is_business boolean default true,
  p_on_date           date default current_date
)
returns table (
  percent    numeric,
  treatment  text,
  note       text
)
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  s public.vat_settings%rowtype;
  v_rate numeric;
begin
  select * into s from public.vat_settings where id = 1;

  -- Not registered: no VAT on anything, and the invoice has to say why
  -- rather than show a zero somebody will query.
  if s is null or not s.is_registered then
    return query select 0::numeric, 'not_registered',
      'AfriLynq is not currently registered for VAT, so no VAT is charged.';
    return;
  end if;

  select r.percent into v_rate
    from public.vat_rates r
   where r.country = s.home_country
     and r.code = 'standard'
     and r.valid_from <= p_on_date
     and (r.valid_to is null or r.valid_to > p_on_date)
   order by r.valid_from desc
   limit 1;

  if v_rate is null then
    return query select 0::numeric, 'no_rate',
      'No VAT rate is on file for that date. Tell AfriLynq.';
    return;
  end if;

  -- Customer in the same country as us: ordinary domestic supply.
  if p_customer_country = s.home_country then
    return query select v_rate, 'standard',
      format('VAT at %s%% (United Kingdom).', trim(to_char(v_rate, 'FM999990.00')));
    return;
  end if;

  -- Business customer abroad. The supply is where they belong, so it is
  -- outside the scope of UK VAT and they account for it at their end if
  -- their own country has such a thing.
  if coalesce(p_customer_is_business, true) then
    return query select 0::numeric, 'outside_scope',
      'Outside the scope of UK VAT. The place of supply is where the '
      'customer belongs, and the customer accounts for any tax due under '
      'their own rules.';
    return;
  end if;

  -- A consumer abroad. Rare here, and the rules for it depend on what is
  -- being supplied, so this does not guess: it charges the home rate and
  -- says it needs checking, which is the safe direction.
  return query select v_rate, 'review',
    'Charged at the UK rate. A supply to a private individual outside the '
    'UK may be treated differently; AfriLynq should check this one.';
end;
$$;

grant execute on function app.vat_treatment(char, boolean, date)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The money
-- ---------------------------------------------------------------------------
-- Takes a net figure and returns the VAT and the gross. Rounding is done
-- once, here, to the minor unit: doing it in the application as well is how
-- an invoice ends up a penny out from the payment taken.

create or replace function public.fee_vat(
  p_net_minor        bigint,
  p_customer_country char(2),
  p_customer_is_business boolean default true,
  p_on_date          date default current_date
)
returns table (
  net_minor   bigint,
  vat_minor   bigint,
  gross_minor bigint,
  percent     numeric,
  treatment   text,
  note        text
)
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  t record;
  v_vat bigint;
begin
  select * into t from app.vat_treatment(p_customer_country, p_customer_is_business, p_on_date);

  -- round() rather than truncate, which is what HMRC allows for a total
  -- and what every invoice a buyer has ever seen does.
  v_vat := round(p_net_minor * t.percent / 100.0);

  return query select
    p_net_minor,
    v_vat,
    p_net_minor + v_vat,
    t.percent,
    t.treatment,
    t.note;
end;
$$;

grant execute on function public.fee_vat(bigint, char, boolean, date)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Recording it against what was charged
-- ---------------------------------------------------------------------------
-- Promotions are the first thing AfriLynq invoices directly, so they carry
-- the columns. Commission on an order is deducted rather than invoiced and
-- is handled at payout; the same function works for both.

alter table public.promotions
  add column if not exists vat_minor   bigint,
  add column if not exists vat_percent numeric(5,2),
  add column if not exists vat_treatment text;

comment on column public.promotions.vat_minor is
  'VAT on the placement fee, worked out when it was settled and stored. '
  'Not recomputed on read: the rate that applied on the day is the rate '
  'that belongs on the invoice forever.';

-- ---------------------------------------------------------------------------
-- 6. Changing the settings
-- ---------------------------------------------------------------------------

create or replace function public.set_vat_settings(
  p_is_registered  boolean,
  p_vat_number     text default null,
  p_registered_from date default null,
  p_invoice_note   text default null,
  p_supply_basis   text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can change the VAT settings';
  end if;

  if p_is_registered and (p_vat_number is null or btrim(p_vat_number) = '') then
    raise exception 'A registered business needs its VAT number on its invoices';
  end if;

  if p_supply_basis is not null and p_supply_basis not in ('agent', 'principal') then
    raise exception 'The basis is either agent or principal';
  end if;

  update public.vat_settings
     set is_registered = p_is_registered,
         vat_number = nullif(btrim(p_vat_number), ''),
         registered_from = coalesce(p_registered_from, registered_from),
         invoice_note = nullif(btrim(p_invoice_note), ''),
         supply_basis = coalesce(p_supply_basis, supply_basis)
   where id = 1;
end;
$$;

revoke all on function public.set_vat_settings(boolean, text, date, text, text)
  from anon, authenticated;
grant execute on function public.set_vat_settings(boolean, text, date, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Reading rules
-- ---------------------------------------------------------------------------
-- The settings are public on purpose. A VAT number is printed on every
-- invoice a business issues; hiding it here would be pointless and it is
-- what lets a supplier's own accountant check who they are dealing with.

alter table public.vat_settings enable row level security;
alter table public.vat_rates enable row level security;

drop policy if exists vat_settings_read on public.vat_settings;
create policy vat_settings_read on public.vat_settings
  for select to anon, authenticated using (true);

drop policy if exists vat_settings_admin on public.vat_settings;
create policy vat_settings_admin on public.vat_settings
  for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

drop policy if exists vat_rates_read on public.vat_rates;
create policy vat_rates_read on public.vat_rates
  for select to anon, authenticated using (true);

drop policy if exists vat_rates_admin on public.vat_rates;
create policy vat_rates_admin on public.vat_rates
  for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

revoke all on public.vat_settings, public.vat_rates from anon, authenticated;
grant select on public.vat_settings, public.vat_rates to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. VAT on a placement
-- ---------------------------------------------------------------------------
-- settle_promotion replaced so that the moment a placement is marked paid,
-- the VAT that applied on that day is worked out and stored against it.
-- Stored rather than recomputed on read, because the rate on the day is the
-- rate that belongs on the invoice forever.
--
-- The customer here is the supplier buying the placement, so their country
-- decides the treatment. Most are outside the UK, which means most
-- placements carry no UK VAT at all. That is the correct answer and it is
-- why the invoice says "outside the scope" rather than showing a zero.

create or replace function public.settle_promotion(
  p_id          uuid,
  p_decision    text,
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
  v_country char(2);
  v_vat record;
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

  select days into v_days from public.promotion_plans where id = v.plan_id;

  v_start := greatest(coalesce(p_starts_on, v.starts_on, current_date), current_date);
  v_end   := v_start + (v_days - 1);

  if not public.placement_has_room(v.placement, v_start, v_end) then
    raise exception 'That placement is full for those dates';
  end if;

  -- Whose country decides the treatment: the supplier paying for the slot.
  select c.country_code into v_country
    from public.companies c where c.id = v.company_id;

  select * into v_vat
    from public.fee_vat(v.price_minor, coalesce(v_country, 'GB'), true, current_date);

  update public.promotions
     set status = 'paid',
         starts_on = v_start,
         ends_on = v_end,
         paid_via = coalesce(p_paid_via, 'manual'),
         payment_ref = p_payment_ref,
         paid_at = now(),
         admin_note = p_note,
         vat_minor = v_vat.vat_minor,
         vat_percent = v_vat.percent,
         vat_treatment = v_vat.treatment,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_id;
end;
$$;

revoke all on function public.settle_promotion(uuid, text, date, text, text, text)
  from anon, authenticated;
grant execute on function public.settle_promotion(uuid, text, date, text, text, text)
  to authenticated;
