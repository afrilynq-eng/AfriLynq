-- Turning notifications on and off.
--
-- The notifications table and the email sender have both existed for a
-- while. What has been missing is any way for a person to say what they
-- want. This adds that, and it draws one line that the rest of the design
-- follows from:
--
--   The in-app row is always written. Email is what can be switched off.
--
-- That line is not a compromise, it is the point. These rows are the record
-- that somebody was told their payout was released or that a dispute was
-- raised against them. If a preference could stop the row being written,
-- then "I was never told" would have no answer, and the person who turned
-- the setting off six months ago would be the one who suffers for it. The
-- inbox is theirs to control. The record is ours to keep.
--
-- Categories rather than one switch per kind. Nine individual toggles is a
-- wall nobody reads, and the kinds within a category always travel together
-- anyway: anyone who wants "order shipped" wants "order delivered".

create table if not exists public.notification_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,

  -- Orders moving: paid, shipped, delivered, delivery confirmed.
  email_orders    boolean not null default true,
  -- Money: payment received, payout approved, payout paid.
  email_money     boolean not null default true,
  -- When something has gone wrong: disputes raised and resolved.
  email_problems  boolean not null default true,
  -- Somebody wrote to you.
  email_messages  boolean not null default true,

  -- News, tips and anything we are promoting.
  --
  -- Off by default, and deliberately not grouped with the others. The rest
  -- of this table is transactional: it concerns something the person is
  -- already party to. This one is marketing, and marketing is opt in. With
  -- buyers in the UK that is not only manners, it is what the rules there
  -- expect, and a default of true would be us deciding on their behalf.
  email_product   boolean not null default false,

  -- Everything off until this moment, without losing the settings above.
  -- Somebody going on leave wants silence for two weeks, not to rebuild
  -- their preferences afterwards.
  paused_until    timestamptz,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.notification_settings is
  'Per person email preferences. A missing row means the defaults, so '
  'nobody has to have one. In-app notification rows are always written '
  'whatever this says: they are the record that somebody was told.';

drop trigger if exists notification_settings_touch on public.notification_settings;
create trigger notification_settings_touch
  before update on public.notification_settings
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Reading rules
-- ---------------------------------------------------------------------------
-- Yours alone. No admin policy: an administrator has no reason to read
-- somebody's email preferences, and the sender below runs as owner anyway.

alter table public.notification_settings enable row level security;

drop policy if exists notification_settings_own on public.notification_settings;
create policy notification_settings_own on public.notification_settings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.notification_settings from anon, authenticated;
grant select, insert, update on public.notification_settings to authenticated;

-- ---------------------------------------------------------------------------
-- What the sender asks
-- ---------------------------------------------------------------------------
-- One function, called from lib/notify.ts before any email goes out. Putting
-- the decision here rather than in the application means a new caller cannot
-- forget to ask: there is one place that knows, and it is the place the
-- email has to come through.
--
-- A kind this function does not recognise is emailed. That default is
-- chosen on purpose. The alternative, staying silent about anything not yet
-- categorised, would mean a new kind of notification quietly reaching
-- nobody, and silence is the one failure nobody reports.

create or replace function public.may_email(
  p_user_id uuid,
  p_kind     text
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

  -- No row means the defaults, which are on for everything transactional.
  if not found then
    return p_kind not in ('product_news');
  end if;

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

comment on function public.may_email(uuid, text) is
  'Whether an email of this kind may be sent to this person right now. '
  'An unrecognised kind returns true: a new notification reaching nobody '
  'because it was not categorised is a silent failure, and silence is the '
  'one kind nobody reports.';

revoke all on function public.may_email(uuid, text) from anon, authenticated;
grant execute on function public.may_email(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Changing them
-- ---------------------------------------------------------------------------
-- Upsert, so the page never has to care whether a row exists. Nulls leave a
-- setting alone, which is what lets one toggle be changed without the form
-- having to send the state of every other one.

create or replace function public.set_notification_settings(
  p_email_orders   boolean default null,
  p_email_money    boolean default null,
  p_email_problems boolean default null,
  p_email_messages boolean default null,
  p_email_product  boolean default null,
  p_paused_until   timestamptz default null,
  p_clear_pause    boolean default false
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to change your notification settings';
  end if;

  insert into public.notification_settings as n (
    user_id, email_orders, email_money, email_problems,
    email_messages, email_product, paused_until
  )
  values (
    auth.uid(),
    coalesce(p_email_orders, true),
    coalesce(p_email_money, true),
    coalesce(p_email_problems, true),
    coalesce(p_email_messages, true),
    coalesce(p_email_product, false),
    p_paused_until
  )
  on conflict (user_id) do update set
    email_orders   = coalesce(p_email_orders,   n.email_orders),
    email_money    = coalesce(p_email_money,    n.email_money),
    email_problems = coalesce(p_email_problems, n.email_problems),
    email_messages = coalesce(p_email_messages, n.email_messages),
    email_product  = coalesce(p_email_product,  n.email_product),
    paused_until   = case
                       when p_clear_pause then null
                       else coalesce(p_paused_until, n.paused_until)
                     end,
    updated_at     = now();
end;
$$;

revoke all on function public.set_notification_settings(
  boolean, boolean, boolean, boolean, boolean, timestamptz, boolean) from anon;
grant execute on function public.set_notification_settings(
  boolean, boolean, boolean, boolean, boolean, timestamptz, boolean) to authenticated;
