-- Cancellations and refunds, as a policy the product actually enforces.
--
-- The pieces for moving money already exist: payments, refunds, disputes,
-- and a seven day hold after delivery. What has been missing is the rule
-- about when an order may be stopped and what happens to the money, and
-- anywhere a buyer could read that rule before they commit.
--
-- The decision that shapes this file:
--
--   The policy lives in app.cancellation_rule and nowhere else.
--
-- The published page reads it, the request function reads it, and the admin
-- screen reads it. A policy written once in SQL and again in prose drifts
-- within a month, and the version a buyer relied on is then not the version
-- the system applied. That is the kind of gap that turns a refund argument
-- into a chargeback.
--
-- What the policy says, and why, for perishable goods moving between
-- continents:
--
--   confirmed      Nothing has been picked or packed. Either side may stop
--                  it, full refund. No reason needed.
--   in_production  The supplier may already have harvested to order. Can be
--                  stopped, but by agreement, and real costs already spent
--                  come out of the refund. A supplier who crops-fails can
--                  still cancel outright: they cannot deliver, and pretending
--                  otherwise just wastes the buyer's week.
--   shipped        Freight is committed and the goods are perishable and
--   in_transit     moving. Cancelling is not a thing that can happen. If
--                  something is wrong it is a dispute when it lands.
--   delivered      Not a cancellation. The buyer has seven days to raise a
--                  dispute before the money releases.
--   completed      Money is with the supplier. Only a dispute, only by
--                  agreement.
--
-- None of that is novel. It is the ordinary shape of produce trading, which
-- is the point: a policy a trader recognises is one they will accept.

-- ---------------------------------------------------------------------------
-- 1. The rule
-- ---------------------------------------------------------------------------

create or replace function app.cancellation_rule(
  p_status app.order_status,
  p_side   text                    -- 'buyer' or 'supplier'
)
returns table (
  allowed          boolean,
  needs_agreement  boolean,
  refund_basis     text,           -- 'full', 'less_costs', 'none'
  headline         text,
  detail           text
)
language sql
immutable
as $$
  -- The columns are named out rather than `select *`, because the table
  -- below carries the status and side it is keyed on and those are not
  -- part of what this returns.
  select r.allowed, r.needs_agreement, r.refund_basis, r.headline, r.detail
  from (values
    -- Nothing has been picked. Stopping costs nobody anything.
    ('confirmed', 'buyer',     true,  false, 'full',
     'Cancel for a full refund',
     'Nothing has been harvested or packed yet, so you can stop this order and get everything back. No reason needed.'),
    ('confirmed', 'supplier',  true,  false, 'full',
     'Cancel and refund the buyer',
     'You have not started. Stopping now returns the buyer''s money in full.'),

    -- The supplier may already have cut to order.
    ('in_production', 'buyer',    true,  true,  'less_costs',
     'Cancel by agreement',
     'Your supplier may already have harvested or packed for this order. We will ask them what has been spent, and refund the rest. If they have spent nothing, you get everything back.'),
    ('in_production', 'supplier', true,  false, 'full',
     'Cancel and refund the buyer',
     'If you cannot fill the order, say so now rather than later. The buyer is refunded in full and can go elsewhere while there is still time.'),

    -- Freight is booked and perishables are moving.
    ('shipped', 'buyer',    false, false, 'none',
     'Too late to cancel',
     'The goods have left and the freight is paid for. If anything is wrong when they arrive, raise it within seven days of delivery and we hold the money until it is settled.'),
    ('shipped', 'supplier', false, false, 'none',
     'Too late to cancel',
     'The goods are with the delivery agent. Anything from here is handled as a dispute.'),
    ('in_transit', 'buyer',    false, false, 'none',
     'Too late to cancel',
     'The goods are in transit. If anything is wrong when they arrive, raise it within seven days of delivery and we hold the money until it is settled.'),
    ('in_transit', 'supplier', false, false, 'none',
     'Too late to cancel',
     'The goods are in transit. Anything from here is handled as a dispute.'),

    -- Delivered is the dispute window, not a cancellation window.
    ('delivered', 'buyer',    false, false, 'none',
     'Raise a dispute instead',
     'You have seven days from delivery to tell us something is wrong. Until then we are still holding the money.'),
    ('delivered', 'supplier', false, false, 'none',
     'Nothing to cancel',
     'The order is delivered. Payment releases seven days after delivery unless the buyer raises something.'),

    ('completed', 'buyer',    false, false, 'none',
     'This order is closed',
     'Payment has gone to the supplier. If something has come to light since, contact us and we will look at it with them.'),
    ('completed', 'supplier', false, false, 'none',
     'This order is closed', 'Payment has been released.'),

    ('cancelled', 'buyer',    false, false, 'none',
     'Already cancelled', 'This order was cancelled.'),
    ('cancelled', 'supplier', false, false, 'none',
     'Already cancelled', 'This order was cancelled.'),
    ('disputed',  'buyer',    false, false, 'none',
     'Already in dispute', 'We are settling this one with you and the supplier.'),
    ('disputed',  'supplier', false, false, 'none',
     'Already in dispute', 'We are settling this one with you and the buyer.')
  ) as r(status, side, allowed, needs_agreement, refund_basis, headline, detail)
  where r.status = p_status::text and r.side = p_side;
$$;

comment on function app.cancellation_rule(app.order_status, text) is
  'The cancellation policy, in one place. The published page, the request '
  'function and the admin screen all read this, so what a buyer was told '
  'and what the system does cannot drift apart.';

grant execute on function app.cancellation_rule(app.order_status, text)
  to anon, authenticated, service_role;

-- A version the policy page can read without an order in hand.
create or replace function public.cancellation_policy()
returns table (
  status          text,
  side            text,
  allowed         boolean,
  needs_agreement boolean,
  refund_basis    text,
  headline        text,
  detail          text
)
language sql
stable
as $$
  select s.status::text, side.side, r.allowed, r.needs_agreement,
         r.refund_basis, r.headline, r.detail
  from (
    select unnest(enum_range(null::app.order_status)) as status
  ) s
  cross join (values ('buyer'), ('supplier')) as side(side)
  cross join lateral app.cancellation_rule(s.status, side.side) r;
$$;

grant execute on function public.cancellation_policy() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Asking to cancel
-- ---------------------------------------------------------------------------

create table if not exists public.order_cancellations (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete restrict,

  requested_by   uuid not null references public.profiles(id),
  requested_side text not null,
  reason         text not null,

  -- The order's state when the request was made, and what the policy said
  -- at that moment. Stored, not recomputed: if the policy changes next
  -- year, this request must still show the terms it was judged under.
  status_at_request app.order_status not null,
  rule_allowed      boolean not null,
  rule_basis        text not null,

  status      text not null default 'open',

  -- Costs the supplier says they have already spent. Only meaningful where
  -- the basis is less_costs.
  costs_minor     bigint,
  refund_minor    bigint,
  currency        char(3) references public.currencies(code),

  -- Set when the refund row is created, so the two are tied together.
  refund_id       uuid references public.refunds(id) on delete set null,

  decision_note   text,
  decided_by      uuid references public.profiles(id),
  decided_at      timestamptz,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint order_cancellations_side
    check (requested_side in ('buyer', 'supplier')),
  constraint order_cancellations_state
    check (status in ('open', 'agreed', 'refused', 'withdrawn')),
  constraint order_cancellations_reason_given
    check (length(trim(reason)) > 0),
  constraint order_cancellations_costs_sane
    check (costs_minor is null or costs_minor >= 0),
  -- An agreed cancellation carries its numbers. Half a decision is how a
  -- row ends up meaning nothing six months later.
  constraint order_cancellations_agreed_complete check (
    status <> 'agreed'
    or (refund_minor is not null and currency is not null and decided_at is not null)
  )
);

comment on table public.order_cancellations is
  'A request to stop an order, and what was decided. Keeps the policy that '
  'applied at the time, so a request can still be read correctly after the '
  'policy changes.';

create index if not exists order_cancellations_order_idx
  on public.order_cancellations (order_id, created_at desc);

create index if not exists order_cancellations_open_idx
  on public.order_cancellations (created_at desc)
  where status = 'open';

drop trigger if exists order_cancellations_touch on public.order_cancellations;
create trigger order_cancellations_touch
  before update on public.order_cancellations
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Which side is this account on
-- ---------------------------------------------------------------------------

create or replace function app.order_side(p_order_id uuid, p_uid uuid default auth.uid())
returns text
language sql
stable
security definer
set search_path = public, app
as $$
  select case
    when o.buyer_company_id in (select app.company_ids_for(p_uid)) then 'buyer'
    when o.supplier_company_id in (select app.company_ids_for(p_uid)) then 'supplier'
    else null
  end
  from public.orders o
  where o.id = p_order_id;
$$;

grant execute on function app.order_side(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Making the request
-- ---------------------------------------------------------------------------

create or replace function public.request_cancellation(
  p_order_id uuid,
  p_reason   text
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_side   text;
  v_status app.order_status;
  v_rule   record;
  v_id     uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to cancel an order';
  end if;

  if p_reason is null or length(btrim(p_reason)) < 3 then
    raise exception 'Say why, so the other side has something to answer';
  end if;

  v_side := app.order_side(p_order_id, auth.uid());
  if v_side is null then
    raise exception 'That order is not yours';
  end if;

  select status into v_status from public.orders where id = p_order_id;

  select * into v_rule from app.cancellation_rule(v_status, v_side);

  -- The policy is the gate, not a suggestion the page makes.
  if not v_rule.allowed then
    raise exception '%', v_rule.detail;
  end if;

  if exists (
    select 1 from public.order_cancellations
     where order_id = p_order_id and status = 'open'
  ) then
    raise exception 'There is already a request open on this order';
  end if;

  insert into public.order_cancellations (
    order_id, requested_by, requested_side, reason,
    status_at_request, rule_allowed, rule_basis
  )
  values (
    p_order_id, auth.uid(), v_side, btrim(p_reason),
    v_status, v_rule.allowed, v_rule.refund_basis
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.request_cancellation(uuid, text) from anon;
grant execute on function public.request_cancellation(uuid, text) to authenticated;

create or replace function public.withdraw_cancellation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare v_order uuid; v_by uuid;
begin
  select order_id, requested_by into v_order, v_by
    from public.order_cancellations where id = p_id and status = 'open';

  if v_order is null then
    raise exception 'That request cannot be withdrawn';
  end if;

  -- Only whoever asked. The other side disagreeing is a refusal, which is
  -- a decision we record, not a quiet deletion.
  if v_by <> auth.uid() then
    raise exception 'Only the person who asked can withdraw it';
  end if;

  update public.order_cancellations
     set status = 'withdrawn' where id = p_id;
end;
$$;

revoke all on function public.withdraw_cancellation(uuid) from anon;
grant execute on function public.withdraw_cancellation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Settling it
-- ---------------------------------------------------------------------------
-- Admin only. This is where an order is actually stopped and money is
-- actually sent back, so it is the one place that writes the refund row,
-- and it refuses to invent a figure: a less_costs cancellation needs the
-- costs stated before it can be agreed.

create or replace function public.decide_cancellation(
  p_id          uuid,
  p_decision    text,              -- 'agreed' or 'refused'
  p_costs_minor bigint default null,
  p_note        text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  c public.order_cancellations%rowtype;
  o public.orders%rowtype;
  v_payment uuid;
  v_refund  bigint;
  v_refund_id uuid;
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can settle a cancellation';
  end if;

  if p_decision not in ('agreed', 'refused') then
    raise exception 'Unknown decision';
  end if;

  select * into c from public.order_cancellations where id = p_id;
  if not found then raise exception 'No such request'; end if;
  if c.status <> 'open' then
    raise exception 'That request has already been settled';
  end if;

  if p_decision = 'refused' then
    if p_note is null or btrim(p_note) = '' then
      raise exception 'Say why, so they have something to act on';
    end if;
    update public.order_cancellations
       set status = 'refused', decision_note = p_note,
           decided_by = auth.uid(), decided_at = now()
     where id = p_id;
    return;
  end if;

  select * into o from public.orders where id = c.order_id;

  -- What goes back.
  if c.rule_basis = 'full' then
    v_refund := o.total_minor;
  elsif c.rule_basis = 'less_costs' then
    if p_costs_minor is null then
      raise exception 'State the costs already spent, or there is no way to work out the refund';
    end if;
    if p_costs_minor > o.total_minor then
      raise exception 'Costs cannot be more than the order was worth';
    end if;
    v_refund := o.total_minor - p_costs_minor;
  else
    raise exception 'The policy does not allow a cancellation at this stage';
  end if;

  -- The payment this order was settled with, if there is one. An order
  -- cancelled before payment has nothing to send back, and that is a
  -- normal case rather than an error.
  select id into v_payment
    from public.payments
   where order_id = c.order_id and status = 'succeeded'
   order by created_at desc
   limit 1;

  if v_payment is not null and v_refund > 0 then
    insert into public.refunds (
      payment_id, order_id, status, currency, amount_minor, reason, created_by
    )
    values (
      v_payment, c.order_id, 'pending', o.currency, v_refund,
      format('Order cancelled at %s. %s', c.status_at_request,
             coalesce(p_note, c.reason)),
      auth.uid()
    )
    returning id into v_refund_id;
  end if;

  update public.order_cancellations
     set status = 'agreed',
         costs_minor = p_costs_minor,
         refund_minor = v_refund,
         currency = o.currency,
         refund_id = v_refund_id,
         decision_note = p_note,
         decided_by = auth.uid(),
         decided_at = now()
   where id = p_id;

  update public.orders
     set status = 'cancelled'
   where id = c.order_id;
end;
$$;

revoke all on function public.decide_cancellation(uuid, text, bigint, text)
  from anon, authenticated;
grant execute on function public.decide_cancellation(uuid, text, bigint, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Reading rules
-- ---------------------------------------------------------------------------
-- Both sides of an order see its requests, because a cancellation is a
-- conversation between them and hiding one side's request from the other
-- would make it impossible to answer.

alter table public.order_cancellations enable row level security;

drop policy if exists order_cancellations_parties on public.order_cancellations;
create policy order_cancellations_parties on public.order_cancellations
  for select to authenticated
  using (app.order_side(order_id, auth.uid()) is not null);

drop policy if exists order_cancellations_admin on public.order_cancellations;
create policy order_cancellations_admin on public.order_cancellations
  for all to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

revoke all on public.order_cancellations from anon, authenticated;
-- Select only. Everything a trader does goes through the functions above,
-- so there is no grant that would let one agree its own refund.
grant select on public.order_cancellations to authenticated;
