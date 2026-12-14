-- Messaging a delivery agent.
--
-- Promised at the 29 November meeting ("users can message an agent on
-- AfriLynq") and not built until now.
--
-- Why this extends the existing tables instead of adding new ones
-- ---------------------------------------------------------------
-- A separate agent_messages table would have been quicker and carried no
-- regression risk at all. It was rejected because public.message_flags has
-- foreign keys to public.messages and public.message_threads, so a parallel
-- table would have been an unmoderated channel: no contact-swap detection,
-- no admin queue, no immutability guarantee. Collins asked for monitoring
-- and flagging "across the platform", and a second messaging system that
-- nobody can moderate is not that.
--
-- Extending these tables means every one of those already applies. The
-- auto-flag trigger in particular needed no change at all: it reads only
-- the message id, thread id and body, so it fires on agent messages the
-- moment they exist.
--
-- How the regression risk is handled
-- ----------------------------------
-- Not one existing policy is modified. RLS policies are OR'd together, so
-- new participants get new policies and the buyer-to-supplier path is left
-- exactly as it was. The only changes to existing objects are widening ones
-- that cannot reject a row that was previously accepted: three columns made
-- nullable, and one CHECK relaxed.
--
-- Three parties can now be on a thread's "asking" side rather than one,
-- because a shopper has no company. That is not a new idea here: payments
-- already carries buyer_company_id and buyer_profile_id with a
-- num_nonnulls check, and this follows that pattern rather than inventing
-- a second one.

-- ---------------------------------------------------------------------------
-- 1. Widening the tables
-- ---------------------------------------------------------------------------

alter table public.message_threads
  add column if not exists carrier_id uuid references public.carriers(id) on delete cascade,
  add column if not exists buyer_profile_id uuid references public.profiles(id) on delete cascade;

alter table public.message_threads alter column buyer_company_id drop not null;
alter table public.message_threads alter column supplier_company_id drop not null;

comment on column public.message_threads.carrier_id is
  'Set when the other party is a delivery agent rather than a supplier. '
  'Exactly one of supplier_company_id and carrier_id is set.';
comment on column public.message_threads.buyer_profile_id is
  'Set when the asking party is a shopper, who has no company. Exactly one '
  'of buyer_company_id and buyer_profile_id is set.';

alter table public.messages
  add column if not exists sender_carrier_id uuid references public.carriers(id) on delete restrict;

alter table public.messages alter column sender_company_id drop not null;

comment on column public.messages.sender_carrier_id is
  'Set when a delivery agent sent it. A shopper sets neither this nor '
  'sender_company_id: they are identified by sender_id alone.';

-- Exactly one party on each side of a thread.
alter table public.message_threads
  drop constraint if exists message_threads_one_asker;
alter table public.message_threads
  add constraint message_threads_one_asker check (
    num_nonnulls(buyer_company_id, buyer_profile_id) = 1
  );

alter table public.message_threads
  drop constraint if exists message_threads_one_counterparty;
alter table public.message_threads
  add constraint message_threads_one_counterparty check (
    num_nonnulls(supplier_company_id, carrier_id) = 1
  );

-- The original required an enquiry or an order, because a thread without
-- commercial context could not have its access decided. An agent thread
-- decides access from carrier_id, so it does not need one: somebody reading
-- an agent's profile and asking a question has no order yet, and making
-- them raise one first would defeat the point.
alter table public.message_threads
  drop constraint if exists message_threads_context;
alter table public.message_threads
  add constraint message_threads_context check (
    enquiry_id is not null or order_id is not null or carrier_id is not null
  );

-- A sender is a company or an agent or neither, never both.
alter table public.messages
  drop constraint if exists messages_one_sender_org;
alter table public.messages
  add constraint messages_one_sender_org check (
    num_nonnulls(sender_company_id, sender_carrier_id) <= 1
  );

create index if not exists message_threads_carrier_idx
  on public.message_threads (carrier_id, last_message_at desc)
  where carrier_id is not null;

create index if not exists message_threads_asker_profile_idx
  on public.message_threads (buyer_profile_id, last_message_at desc)
  where buyer_profile_id is not null;

-- ---------------------------------------------------------------------------
-- 2. One answer to "is this person in this thread"
-- ---------------------------------------------------------------------------
-- There are now four ways to be a party, and the question was being asked
-- in five places with the OR-chain written out each time. That is how the
-- agent case would get missed in one of them. One function, used
-- everywhere, so adding a fifth party later is one edit.
--
-- Not used in the message_threads policies themselves: a security definer
-- function that reads message_threads, called from a policy on
-- message_threads, is a recursion waiting to happen. Those stay inlined.

create or replace function app.in_thread(p_thread_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select exists (
    select 1 from public.message_threads t
    where t.id = p_thread_id
      and (
        t.buyer_company_id in (select app.company_ids_for(auth.uid()))
        or t.supplier_company_id in (select app.company_ids_for(auth.uid()))
        or t.buyer_profile_id = auth.uid()
        or (t.carrier_id is not null and t.carrier_id = app.agent_id_for(auth.uid()))
      )
  );
$$;

comment on function app.in_thread(uuid) is
  'Whether the caller is a party to this thread, by any of the four routes: '
  'buyer company, supplier company, shopper profile, or delivery agent. '
  'Deliberately does not include administrators, so callers have to say '
  'whether an administrator should see a thing.';

revoke all on function app.in_thread(uuid) from public, anon;
grant execute on function app.in_thread(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. New policies, existing ones untouched
-- ---------------------------------------------------------------------------
-- agent_id_for rather than carrier_id_for on purpose. carrier_id_for
-- requires the agent to be active, which suspension turns off, and an agent
-- whose insurance has lapsed must still be able to read and answer their
-- messages. Losing the conversation is not part of the penalty.

drop policy if exists message_threads_agent_party on public.message_threads;
create policy message_threads_agent_party on public.message_threads
  for all to authenticated
  using (
    buyer_profile_id = auth.uid()
    or (carrier_id is not null and carrier_id = app.agent_id_for(auth.uid()))
  )
  with check (
    buyer_profile_id = auth.uid()
    or (carrier_id is not null and carrier_id = app.agent_id_for(auth.uid()))
  );

drop policy if exists messages_agent_read on public.messages;
create policy messages_agent_read on public.messages
  for select to authenticated
  using (
    exists (
      select 1 from public.message_threads t
      where t.id = messages.thread_id
        and (
          t.buyer_profile_id = auth.uid()
          or (t.carrier_id is not null and t.carrier_id = app.agent_id_for(auth.uid()))
        )
    )
  );

-- An agent replying. sender_carrier_id must be their own agent and must
-- match the thread's, so an agent cannot post into somebody else's.
drop policy if exists messages_agent_insert on public.messages;
create policy messages_agent_insert on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and sender_carrier_id is not null
    and sender_carrier_id = app.agent_id_for(auth.uid())
    and exists (
      select 1 from public.message_threads t
      where t.id = messages.thread_id
        and t.is_closed = false
        and t.carrier_id = messages.sender_carrier_id
    )
  );

-- A shopper writing, who has no company to be a member of. Both org
-- columns must be null: a shopper claiming a company is a shopper lying.
drop policy if exists messages_shopper_insert on public.messages;
create policy messages_shopper_insert on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and sender_company_id is null
    and sender_carrier_id is null
    and exists (
      select 1 from public.message_threads t
      where t.id = messages.thread_id
        and t.is_closed = false
        and t.buyer_profile_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Starting one
-- ---------------------------------------------------------------------------
-- The thread and its first message in one call, because a thread with no
-- message in it is an empty row somebody has to explain.
--
-- Only listable agents. Messaging an agent who is suspended or still a
-- draft would start a conversation with somebody who is not open for
-- business, and the reply would have to be an apology.

create or replace function public.start_agent_thread(
  p_carrier_id uuid,
  p_subject    text,
  p_body       text
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_thread  uuid;
  v_company uuid;
  v_listable boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in to message a delivery agent';
  end if;

  if p_body is null or btrim(p_body) = '' then
    raise exception 'Write your message first';
  end if;

  select app.agent_is_listable(c.verification, c.active, c.insurance_expires_on)
    into v_listable
    from public.carriers c where c.id = p_carrier_id;

  if v_listable is null then
    raise exception 'No such delivery agent';
  end if;

  if not v_listable then
    raise exception 'That delivery agent is not currently taking enquiries';
  end if;

  -- An agent messaging another agent is not a thing this is for.
  if app.agent_id_for(auth.uid()) is not null then
    raise exception 'Delivery agent accounts cannot start enquiries';
  end if;

  -- A company if they have one, otherwise themselves. Both routes exist
  -- because a shopper has no company and is still allowed to ask.
  -- company_ids_for returns a set, not an array.
  select c into v_company from app.company_ids_for(auth.uid()) as c limit 1;

  -- One open thread per asker per agent. Without this, a person clicking
  -- twice gets two conversations and the agent answers the wrong one.
  select t.id into v_thread
    from public.message_threads t
   where t.carrier_id = p_carrier_id
     and t.is_closed = false
     and (
       (v_company is not null and t.buyer_company_id = v_company)
       or (v_company is null and t.buyer_profile_id = auth.uid())
     )
   limit 1;

  if v_thread is null then
    insert into public.message_threads (
      subject, carrier_id, buyer_company_id, buyer_profile_id
    )
    values (
      nullif(btrim(coalesce(p_subject, '')), ''),
      p_carrier_id,
      v_company,
      case when v_company is null then auth.uid() else null end
    )
    returning id into v_thread;
  end if;

  insert into public.messages (
    thread_id, sender_id, sender_company_id, sender_carrier_id, body
  )
  values (v_thread, auth.uid(), v_company, null, btrim(p_body));

  return v_thread;
end;
$$;

revoke all on function public.start_agent_thread(uuid, text, text) from public, anon;
grant execute on function public.start_agent_thread(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Replying as an agent
-- ---------------------------------------------------------------------------

create or replace function public.agent_reply(
  p_thread_id uuid,
  p_body      text
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_carrier uuid;
begin
  v_carrier := app.agent_id_for(auth.uid());
  if v_carrier is null then
    raise exception 'Not a delivery agent account';
  end if;

  if p_body is null or btrim(p_body) = '' then
    raise exception 'Write your reply first';
  end if;

  if not exists (
    select 1 from public.message_threads t
    where t.id = p_thread_id and t.carrier_id = v_carrier and t.is_closed = false
  ) then
    raise exception 'That conversation is not one you can reply to';
  end if;

  insert into public.messages (
    thread_id, sender_id, sender_company_id, sender_carrier_id, body
  )
  values (p_thread_id, auth.uid(), null, v_carrier, btrim(p_body));
end;
$$;

revoke all on function public.agent_reply(uuid, text) from public, anon;
grant execute on function public.agent_reply(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The two functions that were counting parties the old way
-- ---------------------------------------------------------------------------
-- Both gated on company membership alone, so an agent or a shopper could
-- not read their own thread or report a message in it. Rewritten against
-- app.in_thread so there is one definition of a party.

-- Dropped rather than replaced: this adds sender_carrier_id to the return
-- table, and Postgres refuses "create or replace" when the return type
-- changes. Caught by running the flagging suite against a database that
-- already had the old one, which is the only way this shows up.
drop function if exists public.thread_messages(uuid);

create or replace function public.thread_messages(p_thread_id uuid)
returns table (
  id                uuid,
  sender_id         uuid,
  sender_company_id uuid,
  sender_carrier_id uuid,
  body              text,
  created_at        timestamptz,
  withheld          boolean,
  mine              boolean
)
language sql
stable
security definer
set search_path = public, app
as $$
  select
    m.id,
    m.sender_id,
    m.sender_company_id,
    m.sender_carrier_id,
    case
      when f.withheld and m.sender_id <> auth.uid()
        then 'This message was withheld by AfriLynq.'
      else m.body
    end as body,
    m.created_at,
    coalesce(f.withheld, false) as withheld,
    m.sender_id = auth.uid() as mine
  from public.messages m
  left join lateral (
    select bool_or(mf.withheld) as withheld
    from public.message_flags mf
    where mf.message_id = m.id
  ) f on true
  where m.thread_id = p_thread_id
    and (app.in_thread(p_thread_id) or app.is_platform_admin())
  order by m.created_at;
$$;

comment on function public.thread_messages(uuid) is
  'A thread as a party should see it, with withheld messages replaced. The '
  'sender always sees their own words: hiding them would be baffling and '
  'they already know what they wrote. Parties now include delivery agents '
  'and shoppers, via app.in_thread.';

revoke all on function public.thread_messages(uuid) from public, anon;
grant execute on function public.thread_messages(uuid) to authenticated;

create or replace function public.flag_message(
  p_message_id uuid,
  p_reason     text,
  p_note       text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_thread uuid;
  v_id     uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to report a message';
  end if;

  if p_reason not in ('off_platform', 'abuse', 'spam', 'fraud', 'other') then
    raise exception 'Choose why you are reporting it';
  end if;

  if p_reason = 'other' and (p_note is null or btrim(p_note) = '') then
    raise exception 'Tell us what is wrong with it';
  end if;

  -- Only somebody in the thread. Otherwise a message id picked up
  -- elsewhere could be used to find out whether it exists.
  select m.thread_id into v_thread
    from public.messages m
   where m.id = p_message_id
     and app.in_thread(m.thread_id);

  if v_thread is null then
    raise exception 'That message is not one you can report';
  end if;

  insert into public.message_flags (
    message_id, thread_id, raised_by, reason, note
  )
  values (p_message_id, v_thread, auth.uid(), p_reason, nullif(btrim(p_note), ''))
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.message_flags
     where message_id = p_message_id and raised_by = auth.uid() and status = 'open';
  end if;

  return v_id;
end;
$$;

revoke all on function public.flag_message(uuid, text, text) from public, anon;
grant execute on function public.flag_message(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. An agent's own conversations
-- ---------------------------------------------------------------------------

create or replace function public.my_agent_threads()
returns table (
  id              uuid,
  subject         text,
  last_message_at timestamptz,
  asker           text,
  unread          integer
)
language sql
stable
security definer
set search_path = public, app
as $$
  select
    t.id,
    t.subject,
    t.last_message_at,
    coalesce(c.trading_name, c.legal_name, p.full_name, 'A shopper') as asker,
    -- read_by_supplier_at lives on the message, not the thread, and is
    -- reused here as "the party who is not the asker has read it". A
    -- separate read_by_carrier_at would be cleaner and is not worth a
    -- column while one party is ever an agent or a supplier, never both.
    (select count(*)::int from public.messages m
      where m.thread_id = t.id
        and m.sender_carrier_id is null
        and m.read_by_supplier_at is null
    ) as unread
  from public.message_threads t
  left join public.companies c on c.id = t.buyer_company_id
  left join public.profiles p on p.id = t.buyer_profile_id
  where t.carrier_id = app.agent_id_for(auth.uid())
  order by t.last_message_at desc nulls last;
$$;

revoke all on function public.my_agent_threads() from public, anon;
grant execute on function public.my_agent_threads() to authenticated;
