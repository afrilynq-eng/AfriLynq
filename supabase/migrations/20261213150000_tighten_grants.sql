-- Closing a grant leak in my own earlier migrations.
--
-- What was wrong
-- --------------
-- Postgres grants EXECUTE on a new function to PUBLIC by default. Several
-- of these migrations then wrote:
--
--   revoke all on function public.whatever(...) from anon, authenticated;
--   grant  execute on function public.whatever(...) to authenticated;
--
-- Revoking from anon does not revoke from PUBLIC, and every role inherits
-- PUBLIC's grants. So anon kept EXECUTE on administrator-only functions
-- including set_vat_settings, settle_promotion and handle_support_question.
-- The revoke looked like it was doing something and was doing nothing.
--
-- What it did not cause
-- ---------------------
-- Nothing was exploitable, and that is worth stating rather than implying.
-- Every one of these functions checks app.is_platform_admin() as its first
-- statement, so an anonymous call raised "Only an administrator can ..."
-- and changed nothing. Checked by actually calling them as anon rather
-- than by reading the code and assuming.
--
-- So this is defence in depth that silently was not there, not an open
-- door. It is being fixed because the next function somebody writes might
-- not have the internal check, and because a revoke that does nothing is
-- worse than no revoke at all: it reads as a control during review.
--
-- How this is written
-- -------------------
-- Driven from the catalogue rather than from a hand written list of
-- signatures. Three of these functions have multi-line signatures and one
-- has defaults; typing them out again is how a revoke silently misses an
-- overload and the problem survives its own fix.
--
-- The order matters. public.admin_decide_company never had an explicit
-- grant to authenticated: it has been reachable only through PUBLIC. A
-- straight revoke would have taken company verification away from the
-- admin panel. So each function is granted to authenticated first and the
-- PUBLIC grant removed second.

do $$
declare
  r record;
  n int := 0;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p
      join pg_namespace ns on ns.oid = p.pronamespace
     where ns.nspname = 'public'
       and p.proname in (
         -- Administrator only, every one guarded by is_platform_admin().
         'admin_decide_company',
         'admin_respond_to_proposal',
         'admin_review_event',
         'decide_cancellation',
         'decide_message_flag',
         'handle_support_question',
         'resolve_dispute',
         'review_delivery_agent',
         'set_vat_settings',
         'settle_promotion',
         -- Signed in only: these act for the caller, so an anonymous
         -- caller has nothing for them to act on. Each already refuses an
         -- anonymous call on its own ("Sign in to promote a listing"), and
         -- each already has its own grant to authenticated, so removing
         -- PUBLIC takes nothing away from anybody.
         'cancel_promotion',
         'mark_carrier_change_seen',
         'request_promotion',
         'thread_messages'
       )
  loop
    -- First, so that revoking PUBLIC cannot strand a caller that was
    -- only ever reaching the function through it.
    execute format('grant execute on function %s to authenticated', r.sig);
    execute format('revoke all on function %s from public', r.sig);
    execute format('revoke all on function %s from anon', r.sig);
    n := n + 1;
  end loop;

  raise notice 'Tightened % function grants', n;
end $$;

-- The two that are meant to be callable by a signed out visitor, granted
-- explicitly so they do not depend on PUBLIC either. Both are deliberate:
-- fee_vat is a calculation over settings that are public anyway, and
-- log_support_question is how a visitor with no account leaves a question,
-- which is most of the questions worth hearing.
grant execute on function public.fee_vat(bigint, char, boolean, date) to anon;
grant execute on function public.log_support_question(text, text, text[], numeric, text)
  to anon;

-- placement_has_room reports whether a promotion slot is free. Harmless to
-- read and useful on a public page, so it is left reachable, but stated
-- here rather than left to a default nobody chose.
grant execute on function public.placement_has_room(text, date, date) to anon;
