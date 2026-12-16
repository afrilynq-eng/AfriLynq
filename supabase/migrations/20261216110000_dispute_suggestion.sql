-- A suggested resolution, from facts that were recorded at the time.
--
-- Asked for after the 15 December meeting. The important constraint, which
-- Collins and Michael both set: it suggests, a person decides.
--
-- What it is NOT
-- --------------
-- It does not read the conversation and form a view. That version would be
-- a guess wearing a uniform, and it would be a guess about money and blame
-- between two of AfriLynq's own users. A supplier told "the system read
-- your messages and decided against you" has no way to argue with it, and
-- AfriLynq has no way to defend it.
--
-- What it is
-- ----------
-- A rule applied to three things that were written down before anybody was
-- angry:
--
--   1. What went wrong, chosen from the fault table in the 29 November
--      logistics research. That table is mostly settled law rather than
--      AfriLynq policy, which is why it can be stated as rules at all.
--   2. Who put the carrier forward, from order_delivery_choice. Recorded
--      at the moment of choosing, by the system, and unarguable.
--   3. The order's own state and money.
--
-- It shows every fact it used, so the person settling can see the
-- reasoning and disagree with it in a specific place rather than in
-- general.
--
-- The messages still matter. They are how you work out WHICH category
-- something is, and they carry everything the rules do not cover. What
-- they no longer have to carry is the main question.
--
-- Disagreeing is data
-- -------------------
-- What was suggested is stored next to what was actually decided. A rule
-- that administrators overturn every time is a rule that is wrong, and
-- without recording both there is no way to find that out.

-- ---------------------------------------------------------------------------
-- 1. The fault table, as data
-- ---------------------------------------------------------------------------
-- From the research done for the 29 November meeting. Rows rather than a
-- CASE statement so the policy can be read, corrected and shown to a
-- supplier who asks why, without a migration each time.

create table if not exists public.dispute_categories (
  code        text primary key,
  label       text not null,
  -- Who ordinarily answers for this going wrong.
  answerable  text not null,
  -- Why, in words that can be shown to the losing side.
  basis       text not null,
  -- Some of these are genuinely unsettled and should not look decided.
  needs_judgment boolean not null default false,
  sort_order  smallint not null default 100,
  active      boolean not null default true,

  constraint dc_answerable check (
    answerable in ('supplier', 'buyer', 'carrier', 'nobody')
  )
);

comment on table public.dispute_categories is
  'The fault table from the 29 November logistics research. Mostly settled '
  'law rather than AfriLynq policy, which is why it can be stated as rules.';

insert into public.dispute_categories (code, label, answerable, basis, needs_judgment, sort_order)
values
  ('not_delivered', 'The goods never arrived', 'carrier',
   'Goods lost while the carrier held them are the carrier''s responsibility, up to their liability cap.',
   false, 10),

  ('lost_damaged', 'Lost or damaged while the carrier had them', 'carrier',
   'Loss or damage in the carrier''s custody is theirs, up to their liability cap.',
   false, 20),

  ('packaging', 'Damaged because it was badly packed', 'supplier',
   'Packaging failures trace back to whoever packed the goods.',
   false, 30),

  ('misdeclared', 'The carrier mis-declared it on paperwork they prepared', 'carrier',
   'A wrong commodity code on paperwork the carrier prepared is the carrier''s error.',
   false, 40),

  ('wrong_figures', 'The declaration was wrong because the figures given were wrong', 'supplier',
   'Whoever supplied the wrong weight or value answers for it, which is usually the supplier.',
   false, 50),

  ('refused_cargo', 'The carrier took goods they could not legally ship', 'carrier',
   'Carriers publish what they refuse. Accepting it anyway is their error.',
   false, 60),

  ('customs_hold', 'Customs held it for their own checks', 'nobody',
   'Border checks are not a fault on either side, although the buyer must be kept informed.',
   false, 70),

  ('inherent_vice', 'Produce spoiled because it was already going off', 'nobody',
   'Inherent vice is excluded under every transport convention. Nobody carries it under the contract.',
   false, 80),

  ('not_as_described', 'Arrived, but not what was agreed', 'supplier',
   'What was supplied against the specification is the supplier''s responsibility, not the carrier''s.',
   false, 90),

  ('short', 'Less arrived than was paid for', 'supplier',
   'A short shipment is the supplier''s unless the carrier can be shown to have lost part of it.',
   true, 100),

  ('late', 'Late, but it did arrive', 'nobody',
   'Lateness alone is not a fault unless a delivery date was contracted. Check the quotation before deciding.',
   true, 110)
on conflict (code) do nothing;

alter table public.dispute_categories enable row level security;

drop policy if exists dc_read on public.dispute_categories;
create policy dc_read on public.dispute_categories
  for select to anon, authenticated using (active);

drop policy if exists dc_admin on public.dispute_categories;
create policy dc_admin on public.dispute_categories
  for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

revoke all on public.dispute_categories from anon, authenticated;
grant select on public.dispute_categories to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. What the dispute is about, and what we suggested
-- ---------------------------------------------------------------------------

alter table public.disputes
  add column if not exists category text references public.dispute_categories(code),
  -- Kept so a rule that gets overturned every time can be found and fixed.
  add column if not exists suggested_refund_minor bigint,
  add column if not exists suggested_answerable   text,
  add column if not exists followed_suggestion    boolean;

comment on column public.disputes.followed_suggestion is
  'Whether the settlement matched what was suggested. A rule overturned '
  'every time is a rule that is wrong, and without recording both there '
  'is no way to notice.';

create or replace function public.set_dispute_category(
  p_dispute_id uuid,
  p_category   text
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can categorise a dispute';
  end if;

  if not exists (select 1 from public.dispute_categories
                  where code = p_category and active) then
    raise exception 'Unknown category';
  end if;

  update public.disputes
     set category = p_category
   where id = p_dispute_id and status = 'open';
end;
$$;

revoke all on function public.set_dispute_category(uuid, text) from public, anon;
grant execute on function public.set_dispute_category(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The suggestion
-- ---------------------------------------------------------------------------
-- The bridge between the two models is the one line worth understanding:
-- where the fault table says the CARRIER answers, who that actually means
-- depends on how the carrier got there.
--
--   An AfriLynq agent  AfriLynq put them forward, they are insured, and
--                      the platform stands behind it. The buyer is made
--                      whole and AfriLynq pursues the agent.
--   Outside, supplier  The supplier nominated them, so the supplier
--                      answers. The buyer is made whole.
--   Outside, buyer     The buyer nominated them. The supplier did their
--                      part, so their money is released and the buyer
--                      pursues the carrier they chose.
--
-- That is Collins's rule, and it is answerable because proposed_by_side
-- was recorded at the time rather than argued about afterwards.

create or replace function app.suggestion_for(p_dispute_id uuid)
returns table (
  answerable      text,
  refund_minor    bigint,
  release_minor   bigint,
  headline        text,
  basis           text[],
  needs_judgment  boolean
)
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  d        public.disputes%rowtype;
  cat      public.dispute_categories%rowtype;
  dc       public.order_delivery_choice%rowtype;
  v_total  bigint;
  v_ans    text;
  v_refund bigint;
  v_basis  text[] := '{}';
  v_judge  boolean := false;
  v_head   text;
begin
  select * into d from public.disputes where id = p_dispute_id;
  if not found then
    raise exception 'No such dispute';
  end if;

  select total_minor into v_total from public.orders where id = d.order_id;

  -- Nothing to suggest without knowing what went wrong. Said plainly
  -- rather than guessed at from the reason text.
  if d.category is null then
    return query select
      null::text, null::bigint, null::bigint,
      'Choose what went wrong and a suggestion will follow.'::text,
      array['No category has been set yet. The suggestion is built from the fault table, and that needs to know which row applies.']::text[],
      true;
    return;
  end if;

  select * into cat from public.dispute_categories where code = d.category;
  select * into dc from public.order_delivery_choice where order_id = d.order_id;

  v_ans := cat.answerable;
  v_judge := cat.needs_judgment;
  v_basis := v_basis || (cat.label || '. ' || cat.basis);

  -- The bridge.
  if v_ans = 'carrier' then
    if dc.order_id is null then
      v_judge := true;
      v_basis := v_basis || 'No delivery choice was recorded on this order, so there is no record of who put the carrier forward. Decide this one by hand.'::text;
    elsif dc.kind = 'afrilynq' then
      v_ans := 'carrier';
      v_basis := v_basis || 'AfriLynq put this agent forward, and they are verified and insured. The buyer is made whole and AfriLynq pursues the agent.'::text;
    elsif dc.proposed_by_side = 'supplier' then
      v_ans := 'supplier';
      v_basis := v_basis || ('The supplier put ' || coalesce(dc.outside_name, 'this carrier')
        || ' forward, a company AfriLynq has not checked. Under the arrangement agreed at the time, the side that nominates the carrier answers for them.');
    else
      v_ans := 'buyer';
      v_basis := v_basis || ('The buyer put ' || coalesce(dc.outside_name, 'this carrier')
        || ' forward, a company AfriLynq has not checked. Under the arrangement agreed at the time, the side that nominates the carrier answers for them.');
    end if;
  end if;

  -- Money follows responsibility. The buyer is made whole where the other
  -- side or their nominee failed, and the supplier is paid where they did
  -- their part.
  if v_ans in ('supplier', 'carrier') then
    v_refund := v_total;
    v_head := case
      when v_ans = 'carrier'
        then 'Refund the buyer in full, and claim against the agent.'
      else 'Refund the buyer in full.'
    end;
  elsif v_ans = 'buyer' then
    v_refund := 0;
    v_head := 'Release the supplier''s money. The buyer pursues the carrier they chose.';
  else
    v_refund := 0;
    v_head := 'No refund. Nobody is at fault under the contract.';
    v_basis := v_basis || 'The buyer should still be told what happened and why, even though no money moves.'::text;
  end if;

  -- A flagged conversation is worth a look before settling, whatever the
  -- rules say. It does not change the suggestion.
  if exists (
    select 1 from public.message_flags f
    join public.message_threads t on t.id = f.thread_id
    where t.order_id = d.order_id
  ) then
    v_basis := v_basis || 'There are flagged messages on this order. Read them before settling: they do not change the rule, but they may change which category this is.'::text;
  end if;

  if v_judge then
    v_basis := v_basis || 'This one is not clear cut. Treat the figure as a starting point rather than an answer.'::text;
  end if;

  return query select
    v_ans, v_refund, v_total - v_refund, v_head, v_basis, v_judge;
end;
$$;

revoke all on function app.suggestion_for(uuid) from public, anon, authenticated;

/*
  The public face, which is the same rule behind an administrator check.

  Separated because the trigger below has to record the suggestion when a
  dispute is settled, and a trigger that asks who is in the session is a
  trigger that works in testing and silently does nothing in some other
  path. Found exactly that way: it raised, swallowed its own error, and
  stored nothing.
*/
create or replace function public.dispute_suggestion(p_dispute_id uuid)
returns table (
  answerable      text,
  refund_minor    bigint,
  release_minor   bigint,
  headline        text,
  basis           text[],
  needs_judgment  boolean
)
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can see a suggested resolution';
  end if;
  return query select * from app.suggestion_for(p_dispute_id);
end;
$$;

revoke all on function public.dispute_suggestion(uuid) from public, anon;
grant execute on function public.dispute_suggestion(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Recording whether it was followed
-- ---------------------------------------------------------------------------
-- A trigger rather than a change to resolve_dispute, so the settlement
-- path keeps working exactly as it does now and this cannot break a
-- resolution by being wrong.

create or replace function app.record_suggestion_outcome()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  s record;
begin
  if new.status = 'resolved' and old.status <> 'resolved' then
    begin
      select * into s from app.suggestion_for(new.id);
      new.suggested_refund_minor := s.refund_minor;
      new.suggested_answerable := s.answerable;
      new.followed_suggestion :=
        s.refund_minor is not null and s.refund_minor = new.refund_minor;
    exception when others then
      -- Never the reason a settlement fails. The numbers that matter are
      -- already on the row; this is bookkeeping about our own rules.
      null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists disputes_suggestion_outcome on public.disputes;
create trigger disputes_suggestion_outcome
  before update on public.disputes
  for each row execute function app.record_suggestion_outcome();
