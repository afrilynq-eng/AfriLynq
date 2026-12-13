-- Flagging messages, and the oversight behind it.
--
-- Two decisions shape this file, and the first one is forced on us by
-- something that was right the first time.
--
-- 1. Moderation state lives beside a message, never on it.
--
--    app.block_message_mutation already refuses every update and delete on
--    public.messages, and the comment on it says why: it matters the first
--    time a party claims something was never said. Adding a hidden_at
--    column would mean loosening that trigger, and an audit trail that can
--    be edited by whoever has the admin password is not an audit trail. So
--    a withheld message is still there, byte for byte, with a row next to
--    it saying it is withheld and who decided that.
--
-- 2. Detection flags, it never blocks.
--
--    The thing worth catching here is not rudeness, it is two parties
--    swapping phone numbers to take the deal off the platform. AfriLynq's
--    whole income is the commission on an order that completes here, so a
--    message reading "WhatsApp me on 080..." is the one that costs real
--    money. But the same message is perfectly ordinary once an order
--    exists and a driver needs a number at the depot gate. No pattern can
--    tell those apart, so the system raises it to a person and never
--    silently stops a message. Blocking a legitimate delivery contact is a
--    worse failure than reading one false flag.

-- ---------------------------------------------------------------------------
-- 1. What a flag is
-- ---------------------------------------------------------------------------

create table if not exists public.message_flags (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references public.messages(id) on delete cascade,
  thread_id   uuid not null references public.message_threads(id) on delete cascade,

  -- Null when the system raised it rather than a person.
  raised_by   uuid references public.profiles(id),
  raised_by_system boolean not null default false,

  reason      text not null,
  note        text,

  status      text not null default 'open',

  -- Set when an administrator decides the message should not reach the
  -- other party. The message itself is untouched.
  withheld    boolean not null default false,

  decision_note text,
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint message_flags_reason_known check (
    reason in ('off_platform', 'abuse', 'spam', 'fraud', 'other')
  ),
  constraint message_flags_state check (
    status in ('open', 'upheld', 'dismissed')
  ),
  constraint message_flags_note_when_other check (
    reason <> 'other' or (note is not null and length(btrim(note)) > 0)
  ),
  -- A person raising a flag has an id; the system does not. One or the
  -- other, never neither, or nobody can tell where a flag came from.
  constraint message_flags_source check (
    (raised_by_system and raised_by is null)
    or (not raised_by_system and raised_by is not null)
  )
);

comment on table public.message_flags is
  'A message somebody, or the system, thinks needs looking at. Never alters '
  'the message: public.messages is append only on purpose, and an audit '
  'trail an administrator can edit is not one.';

-- One open flag per message per person. Pressing the button twice should
-- not make a queue of two.
create unique index if not exists message_flags_one_per_person
  on public.message_flags (message_id, coalesce(raised_by, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'open';

create index if not exists message_flags_open_idx
  on public.message_flags (created_at desc) where status = 'open';

create index if not exists message_flags_withheld_idx
  on public.message_flags (message_id) where withheld;

drop trigger if exists message_flags_touch on public.message_flags;
create trigger message_flags_touch
  before update on public.message_flags
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Spotting contact details
-- ---------------------------------------------------------------------------
-- Deliberately plain. A clever matcher that catches "zero eight one six..."
-- would also catch a quantity in kilos written out, and every false flag
-- costs somebody here a minute reading a message that was fine.
--
-- What it looks for: an email address, a run of digits long enough to be a
-- phone number, and the names of the apps people actually move to.

create or replace function app.looks_like_contact_swap(p_body text)
returns boolean
language plpgsql
immutable
as $$
declare
  v text := lower(coalesce(p_body, ''));
  v_digits text;
begin
  -- An email address, written normally.
  if v ~ '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[a-z]{2,}' then
    return true;
  end if;

  -- Named somewhere else to talk. These appear in almost every genuine
  -- attempt to move a deal off a marketplace.
  if v ~ '\m(whatsapp|whats app|telegram|signal|wechat|viber|skype)\M' then
    return true;
  end if;

  -- A phone number. Punctuation and spaces are stripped first, because
  -- "080 1234 5678" and "+234-801-234-5678" are the same thing, then we
  -- look for a long enough run of digits. Ten is above anything that turns
  -- up by accident in a price, a weight or a date.
  v_digits := regexp_replace(v, '[^0-9]', '', 'g');
  if length(v_digits) >= 10 and v ~ '[0-9][0-9 ()+.-]{8,}[0-9]' then
    return true;
  end if;

  return false;
end;
$$;

comment on function app.looks_like_contact_swap(text) is
  'Whether a message looks like it is handing over contact details. Used to '
  'raise a flag for a person to read, never to block a message: the same '
  'words are ordinary once a driver needs a number at the depot gate.';

-- ---------------------------------------------------------------------------
-- 3. Raising one automatically
-- ---------------------------------------------------------------------------
-- After insert, so nothing here can stop the message being delivered. If
-- this trigger threw, a legitimate message would bounce with an error its
-- sender could not act on.

create or replace function app.flag_message_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if app.looks_like_contact_swap(new.body) then
    insert into public.message_flags (
      message_id, thread_id, raised_by_system, reason, note
    )
    values (
      new.id, new.thread_id, true, 'off_platform',
      'Looks like contact details being passed. Raised automatically.'
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists messages_autoflag on public.messages;
create trigger messages_autoflag
  after insert on public.messages
  for each row execute function app.flag_message_on_insert();

-- ---------------------------------------------------------------------------
-- 4. Raising one by hand
-- ---------------------------------------------------------------------------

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
    join public.message_threads t on t.id = m.thread_id
   where m.id = p_message_id
     and (t.buyer_company_id in (select app.company_ids_for(auth.uid()))
       or t.supplier_company_id in (select app.company_ids_for(auth.uid())));

  if v_thread is null then
    raise exception 'That message is not one you can report';
  end if;

  insert into public.message_flags (
    message_id, thread_id, raised_by, reason, note
  )
  values (p_message_id, v_thread, auth.uid(), p_reason, nullif(btrim(p_note), ''))
  on conflict do nothing
  returning id into v_id;

  -- Already reported by this person. Saying so is friendlier than an error
  -- about a unique index.
  if v_id is null then
    select id into v_id from public.message_flags
     where message_id = p_message_id and raised_by = auth.uid() and status = 'open';
  end if;

  return v_id;
end;
$$;

revoke all on function public.flag_message(uuid, text, text) from anon;
grant execute on function public.flag_message(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Deciding
-- ---------------------------------------------------------------------------

create or replace function public.decide_message_flag(
  p_id       uuid,
  p_decision text,                 -- 'upheld' or 'dismissed'
  p_withhold boolean default false,
  p_note     text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can decide a flag';
  end if;

  if p_decision not in ('upheld', 'dismissed') then
    raise exception 'Unknown decision';
  end if;

  if p_decision = 'upheld' and (p_note is null or btrim(p_note) = '') then
    raise exception 'Say what was wrong with it, so there is a record';
  end if;

  update public.message_flags
     set status = p_decision,
         -- Withholding only ever goes with upholding. Dismissing a flag
         -- and hiding the message at the same time would be a decision
         -- nobody could explain later.
         withheld = (p_decision = 'upheld' and p_withhold),
         decision_note = p_note,
         decided_by = auth.uid(),
         decided_at = now()
   where id = p_id and status = 'open';

  if not found then
    raise exception 'That flag has already been decided';
  end if;
end;
$$;

revoke all on function public.decide_message_flag(uuid, text, boolean, text)
  from anon, authenticated;
grant execute on function public.decide_message_flag(uuid, text, boolean, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Reading rules
-- ---------------------------------------------------------------------------
-- You see your own flags. You do not see that the other side reported you,
-- and you do not see the system's flags: both would turn moderation into
-- another thing to argue about inside the thread, and somebody who knows
-- exactly what trips the detector can write around it.

alter table public.message_flags enable row level security;

drop policy if exists message_flags_own on public.message_flags;
create policy message_flags_own on public.message_flags
  for select to authenticated
  using (raised_by = auth.uid());

drop policy if exists message_flags_admin on public.message_flags;
create policy message_flags_admin on public.message_flags
  for all to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

revoke all on public.message_flags from anon, authenticated;
grant select on public.message_flags to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Reading a thread with moderation applied
-- ---------------------------------------------------------------------------
-- The body of a withheld message is replaced for the party it was sent to,
-- and left alone for the person who wrote it. Hiding somebody's own words
-- from them would be baffling, and they already know what they typed.
--
-- Runs as owner with the membership check written out, because it has to
-- read message_flags, which a trader cannot.

create or replace function public.thread_messages(p_thread_id uuid)
returns table (
  id                uuid,
  sender_id         uuid,
  sender_company_id uuid,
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
    case
      when f.withheld and m.sender_id <> auth.uid()
        then 'This message was withheld by AfriLynq.'
      else m.body
    end as body,
    m.created_at,
    coalesce(f.withheld, false) as withheld,
    m.sender_id = auth.uid() as mine
  from public.messages m
  join public.message_threads t on t.id = m.thread_id
  left join lateral (
    select bool_or(mf.withheld) as withheld
    from public.message_flags mf
    where mf.message_id = m.id
  ) f on true
  where m.thread_id = p_thread_id
    and (
      t.buyer_company_id in (select app.company_ids_for(auth.uid()))
      or t.supplier_company_id in (select app.company_ids_for(auth.uid()))
      or app.is_platform_admin()
    )
  order by m.created_at;
$$;

comment on function public.thread_messages(uuid) is
  'A thread as a party should see it, with withheld messages replaced. The '
  'sender always sees their own words: hiding them would be baffling and '
  'they already know what they wrote.';

revoke all on function public.thread_messages(uuid) from anon;
grant execute on function public.thread_messages(uuid) to authenticated;
