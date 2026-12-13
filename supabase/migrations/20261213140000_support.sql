-- What people ask that AfriLynq has no answer for.
--
-- The support agent answers from AfriLynq's own written answers and says
-- so plainly when none of them fit. This table is the other half of that:
-- every question it could not answer is kept, so the answers get written
-- from what people actually ask rather than from what somebody imagined
-- they would ask.
--
-- It is deliberately the unanswered ones. Logging every question would
-- bury the useful signal in a hundred rows of "what is your commission",
-- which is already answered.

create table if not exists public.support_questions (
  id          uuid primary key default gen_random_uuid(),

  question    text not null,
  -- 'unsure' means something was close; 'handoff' means nothing was.
  outcome     text not null,
  -- The best guesses offered, so it is clear what the agent nearly said.
  near        text[] not null default '{}',
  best_score  numeric(6,3),

  -- Null for a signed out visitor, which is most of them.
  asked_by    uuid references auth.users(id) on delete set null,
  asking_as   text,

  -- Set when somebody has written an answer, so the queue empties.
  handled_at  timestamptz,
  handled_by  uuid references auth.users(id) on delete set null,
  handled_note text,

  created_at  timestamptz not null default now(),

  constraint support_questions_outcome check (outcome in ('unsure', 'handoff')),
  constraint support_questions_question_length check (
    length(question) between 1 and 2000
  )
);

create index if not exists support_questions_open_idx
  on public.support_questions (created_at desc) where handled_at is null;

comment on table public.support_questions is
  'Questions the support agent could not answer. The FAQ gets written from '
  'these rather than from guesswork about what people will ask.';

-- ---------------------------------------------------------------------------
-- Recording one
-- ---------------------------------------------------------------------------
-- Open to anyone, including signed out visitors, because most people with
-- a question have not made an account yet and those are the questions
-- worth hearing. The length limit and the trim are the whole defence
-- against it being used as a dumping ground; there is nothing to read back
-- out, so there is nothing to gain from filling it.

create or replace function public.log_support_question(
  p_question   text,
  p_outcome    text,
  p_near       text[] default '{}',
  p_best_score numeric default null,
  p_asking_as  text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_q text := btrim(coalesce(p_question, ''));
begin
  if v_q = '' or length(v_q) > 2000 then return; end if;
  if p_outcome not in ('unsure', 'handoff') then return; end if;

  insert into public.support_questions
    (question, outcome, near, best_score, asked_by, asking_as)
  values
    (v_q, p_outcome, coalesce(p_near, '{}'), p_best_score, auth.uid(), p_asking_as);
end;
$$;

grant execute on function public.log_support_question(text, text, text[], numeric, text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Clearing one
-- ---------------------------------------------------------------------------

create or replace function public.handle_support_question(
  p_id   uuid,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Only an administrator can clear a support question';
  end if;

  update public.support_questions
     set handled_at = now(), handled_by = auth.uid(), handled_note = p_note
   where id = p_id and handled_at is null;
end;
$$;

revoke all on function public.handle_support_question(uuid, text) from anon, authenticated;
grant execute on function public.handle_support_question(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Reading rules
-- ---------------------------------------------------------------------------
-- Nobody reads this back except an administrator. A visitor can add to it
-- through the function above and cannot select from it at all, which is
-- what stops it from becoming a place to post things for other people to
-- read.

alter table public.support_questions enable row level security;

drop policy if exists support_questions_admin on public.support_questions;
create policy support_questions_admin on public.support_questions
  for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

revoke all on public.support_questions from anon, authenticated;
