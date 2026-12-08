-- Push alerts: the ones that appear on a phone or a desktop taskbar.
--
-- Builds on 20261206130000, which added the categories a person can switch
-- off. Those categories decide WHAT somebody is told about. This decides
-- WHERE, and adds the second place it can go.
--
-- The important difference from email: a push subscription belongs to a
-- browser, not to a person. Somebody signed in on a phone and a laptop has
-- two, and granting permission on one says nothing about the other. So the
-- rows here are per device, and "push is on" means "at least one device is
-- still listening" rather than a single flag on an account.
--
-- A subscription also dies on its own. The person clears their browser
-- data, uninstalls, or the push service expires it, and nobody tells us.
-- The only signal is a 404 or 410 when we try to send, which is why
-- forget_push_subscription exists and why the sender calls it.
--
-- As with email, the in-app notification row is still always written. Push
-- is a tap on the shoulder, not the record.

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,

  -- The push service URL for this browser. Unique across the table: the
  -- same browser re-subscribing must update its row rather than collect a
  -- second one, or every alert arrives twice.
  endpoint    text not null unique,

  -- The keys the payload is encrypted to. Without these a push can still be
  -- delivered but carries nothing, which would mean an alert that says
  -- "AfriLynq" and nothing else.
  p256dh      text not null,
  auth        text not null,

  -- Only so a person can tell their own devices apart when they come to
  -- turn one off. Not used for anything else.
  label       text,

  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  -- Set when the push service says this endpoint is gone. Kept rather than
  -- deleted immediately so a person can see a device dropped off instead of
  -- quietly wondering why their phone stopped buzzing.
  expired_at   timestamptz,

  constraint push_subscriptions_label_length
    check (label is null or length(label) <= 80)
);

comment on table public.push_subscriptions is
  'One row per browser that has agreed to receive push. Belongs to a device '
  'rather than a person: permission granted on a phone says nothing about '
  'the same account on a laptop.';

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id)
  where expired_at is null;

-- ---------------------------------------------------------------------------
-- Reading rules
-- ---------------------------------------------------------------------------
-- Your own devices and nobody else's. No admin policy: the endpoint and keys
-- in this table are enough to send a notification to somebody's phone, so
-- the fewer people who can read them the better. The sender runs with the
-- service key and is the only thing that needs the whole table.

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- ---------------------------------------------------------------------------
-- Is push wanted at all
-- ---------------------------------------------------------------------------
-- A separate switch from email, because the two are not the same ask. A
-- person may well want a payout to buzz their phone and not want the same
-- thing in their inbox, or the reverse.
--
-- The categories are shared though. What somebody wants to hear about does
-- not change with the channel it arrives on, and two independent sets of
-- five switches would be a wall nobody reads.

alter table public.notification_settings
  add column if not exists push_enabled boolean not null default true;

comment on column public.notification_settings.push_enabled is
  'Whether push may be sent at all. The browser permission is the real gate; '
  'this is the in-app switch, so somebody can go quiet without revoking '
  'permission in browser settings and having to find their way back.';

-- ---------------------------------------------------------------------------
-- May we push this?
-- ---------------------------------------------------------------------------
-- Deliberately the same shape and the same category mapping as may_email.
-- If the two ever disagree about which kinds count as "money", somebody will
-- switch money off and still be buzzed, so they share one list.

create or replace function public.may_push(
  p_user_id uuid,
  p_kind    text
)
returns boolean
language plpgsql
security definer
set search_path = public, app
stable
as $$
declare
  s public.notification_settings%rowtype;
begin
  select * into s from public.notification_settings where user_id = p_user_id;

  if not found then
    return p_kind not in ('product_news');
  end if;

  if not s.push_enabled then
    return false;
  end if;

  -- A pause means silence everywhere. Somebody who paused because they are
  -- on leave did not mean "stop the email but keep buzzing my phone".
  if s.paused_until is not null and s.paused_until > now() then
    return false;
  end if;

  return case
    when p_kind in ('order_paid', 'order_shipped', 'order_delivered',
                    'delivery_confirmed')              then s.email_orders
    when p_kind in ('payment_received', 'payout_approved',
                    'payout_paid')                     then s.email_money
    when p_kind in ('dispute_raised', 'dispute_resolved') then s.email_problems
    when p_kind in ('message_received', 'enquiry_received',
                    'quotation_received')              then s.email_messages
    when p_kind in ('product_news')                    then s.email_product
    else true
  end;
end;
$$;

comment on function public.may_push(uuid, text) is
  'Whether a push alert of this kind may be sent right now. Shares the '
  'category columns with may_email on purpose: the channel differs, what a '
  'person wants to hear about does not.';

revoke all on function public.may_push(uuid, text) from anon, authenticated;
grant execute on function public.may_push(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Registering a device
-- ---------------------------------------------------------------------------
-- Upsert on the endpoint. A browser that re-subscribes, which happens when
-- the push service rotates it, keeps one row rather than leaving a dead one
-- behind that we would go on trying to reach.
--
-- Re-registering also clears expired_at: the endpoint is demonstrably alive
-- again, whatever happened last time.

create or replace function public.register_push_subscription(
  p_endpoint text,
  p_p256dh   text,
  p_auth     text,
  p_label    text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to turn on push alerts';
  end if;

  if p_endpoint is null or p_p256dh is null or p_auth is null then
    raise exception 'That subscription is incomplete';
  end if;

  insert into public.push_subscriptions as ps
    (user_id, endpoint, p256dh, auth, label)
  values
    (auth.uid(), p_endpoint, p_p256dh, p_auth, nullif(btrim(p_label), ''))
  on conflict (endpoint) do update set
    -- The endpoint is unique across everybody, so a device handed to
    -- somebody else must move with it rather than keep notifying the
    -- previous person.
    user_id    = auth.uid(),
    p256dh     = excluded.p256dh,
    auth       = excluded.auth,
    label      = coalesce(excluded.label, ps.label),
    expired_at = null;
end;
$$;

revoke all on function public.register_push_subscription(text, text, text, text) from anon;
grant execute on function public.register_push_subscription(text, text, text, text)
  to authenticated;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to change your push alerts';
  end if;

  -- user_id in the where clause as well as the policy. This is security
  -- definer, so row level security does not apply inside it and the policy
  -- is not what protects this.
  delete from public.push_subscriptions
   where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;

revoke all on function public.remove_push_subscription(text) from anon;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- ---------------------------------------------------------------------------
-- When the push service says an endpoint is gone
-- ---------------------------------------------------------------------------
-- Called by the sender on a 404 or 410. Marked rather than deleted, so the
-- person sees "this device stopped receiving" on their settings page instead
-- of the row vanishing and them wondering why their phone went quiet.

create or replace function public.forget_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  update public.push_subscriptions
     set expired_at = now()
   where endpoint = p_endpoint;
end;
$$;

revoke all on function public.forget_push_subscription(text) from anon, authenticated;
grant execute on function public.forget_push_subscription(text) to service_role;
