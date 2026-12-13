-- Letting a verified delivery agent look after its own registration.
--
-- The bug this fixes: the moment an agent was approved, everything froze.
-- isEditable() in the application allowed draft, rejected and suspended,
-- and nothing else, so a verified agent could not renew an insurance
-- certificate, add a depot, correct a phone number or update its own public
-- summary. The one state where an agent is actually working for us was the
-- one state where they could change nothing.
--
-- Worse, the freeze only existed in the application. carriers_write_self
-- has never checked verification, so the writes were available over the API
-- the whole time and the greyed-out form was false comfort. This migration
-- makes the database the place the rule lives, and the rule is deliberate
-- rather than accidental:
--
--   A verified agent may change what it is offering. It may not change
--   what we checked without us hearing about it.
--
-- Everything editable stays editable. But a change to insurance or to a
-- licence number after approval is written to a log an administrator sees,
-- because those are the fields verification actually turned on. An agent
-- quietly swapping a real policy for a lapsed one is the failure this
-- guards against, and silently un-verifying them for correcting a typo in
-- their insurer's name would be worse than the problem.

-- ---------------------------------------------------------------------------
-- 1. What changed after we approved it
-- ---------------------------------------------------------------------------

create table if not exists public.carrier_changes (
  id          uuid primary key default gen_random_uuid(),
  carrier_id  uuid not null references public.carriers(id) on delete cascade,

  field       text not null,
  old_value   text,
  new_value   text,

  changed_by  uuid references public.profiles(id),
  changed_at  timestamptz not null default now(),

  -- An administrator ticking this off. Not a decision about the agent,
  -- just a record that somebody looked.
  seen_by     uuid references public.profiles(id),
  seen_at     timestamptz
);

comment on table public.carrier_changes is
  'Material changes a verified delivery agent made to its own registration '
  'after approval. Insurance and licences only: the fields verification '
  'turned on. Not an audit of everything, which nobody would read.';

create index if not exists carrier_changes_unseen_idx
  on public.carrier_changes (changed_at desc) where seen_at is null;

create index if not exists carrier_changes_carrier_idx
  on public.carrier_changes (carrier_id, changed_at desc);

-- ---------------------------------------------------------------------------
-- 2. Noticing
-- ---------------------------------------------------------------------------
-- Only for an agent that is already verified. While a registration is in
-- draft the whole thing is a work in progress and logging every keystroke
-- would bury the one change that matters.

create or replace function app.log_carrier_change()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_field text;
  v_old   text;
  v_new   text;
begin
  if old.verification <> 'verified' then
    return new;
  end if;

  foreach v_field in array array[
    'insurer', 'insurance_policy_number', 'liability_limit_minor',
    'goods_in_transit_minor', 'insurance_currency', 'insurance_expires_on',
    'freight_council_number', 'customs_licence_number', 'air_freight_number',
    'legal_name', 'registration_number'
  ] loop
    execute format('select ($1).%I::text, ($2).%I::text', v_field, v_field)
       into v_old, v_new
      using old, new;

    if v_old is distinct from v_new then
      insert into public.carrier_changes (carrier_id, field, old_value, new_value, changed_by)
      values (new.id, v_field, v_old, v_new, auth.uid());
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists carriers_log_changes on public.carriers;
create trigger carriers_log_changes
  after update on public.carriers
  for each row execute function app.log_carrier_change();

-- ---------------------------------------------------------------------------
-- 3. Reading rules
-- ---------------------------------------------------------------------------
-- An agent can see what it changed, which is only fair: it is their own
-- record of what they told us and when. Admins see everything.

alter table public.carrier_changes enable row level security;

drop policy if exists carrier_changes_own on public.carrier_changes;
create policy carrier_changes_own on public.carrier_changes
  for select to authenticated
  using (carrier_id = app.agent_id_for(auth.uid()));

drop policy if exists carrier_changes_admin on public.carrier_changes;
create policy carrier_changes_admin on public.carrier_changes
  for all to authenticated
  using (app.is_platform_admin())
  with check (app.is_platform_admin());

revoke all on public.carrier_changes from anon, authenticated;
grant select on public.carrier_changes to authenticated;

create or replace function public.mark_carrier_change_seen(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can clear a change';
  end if;

  update public.carrier_changes
     set seen_by = auth.uid(), seen_at = now()
   where id = p_id and seen_at is null;
end;
$$;

revoke all on function public.mark_carrier_change_seen(uuid) from anon, authenticated;
grant execute on function public.mark_carrier_change_seen(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. How long until the cover runs out
-- ---------------------------------------------------------------------------
-- The agent's own view of the thing that silently removes them from the
-- directory. Until now the first they knew was work drying up.

create or replace function public.my_agent_standing()
returns table (
  carrier_id           uuid,
  verification         text,
  listed               boolean,
  insurance_expires_on date,
  days_left            integer,
  unseen_changes       integer
)
language sql
stable
security definer
set search_path = public, app
as $$
  select
    c.id,
    c.verification,
    app.agent_is_listable(c.verification, c.active, c.insurance_expires_on),
    c.insurance_expires_on,
    case
      when c.insurance_expires_on is null then null
      else (c.insurance_expires_on - current_date)::int
    end,
    (select count(*)::int from public.carrier_changes cc
      where cc.carrier_id = c.id and cc.seen_at is null)
  from public.carriers c
  where c.id = app.agent_id_for(auth.uid());
$$;

comment on function public.my_agent_standing() is
  'Where an agent stands: listed or not, and how long the insurance has '
  'left. Exists so that lapsing is something they are warned about rather '
  'than something they work out from the work drying up.';

revoke all on function public.my_agent_standing() from anon;
grant execute on function public.my_agent_standing() to authenticated;
