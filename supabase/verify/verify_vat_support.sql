-- Read-only. Changes nothing, inserts nothing.
-- Every row should read PASS.

with checks as (

  -- VAT settings
  select 1 ord, 'vat_settings exists, exactly one row' chk,
    (select count(*)::text from public.vat_settings) got, '1' want
  union all
  select 2, 'starts unregistered, which is the correct state',
    (select is_registered::text from public.vat_settings where id = 1), 'false'
  union all
  select 3, 'basis is agent, VAT on our fees not the goods',
    (select supply_basis from public.vat_settings where id = 1), 'agent'
  union all
  select 4, 'UK standard rate on file',
    (select percent::text from public.vat_rates
      where country='GB' and code='standard' and valid_to is null), '20.00'

  -- The money, worked live
  union all
  select 5, 'a UK fee is charged no VAT while unregistered',
    (select vat_minor::text from public.fee_vat(10000, 'GB')), '0'
  union all
  select 6, 'and it explains why rather than showing a bare zero',
    (select treatment from public.fee_vat(10000, 'GB')), 'not_registered'
  union all
  select 7, 'a Nigerian supplier likewise',
    (select vat_minor::text from public.fee_vat(10000, 'NG')), '0'

  -- Placement columns
  union all
  select 8, 'promotions carries vat_minor',
    (select count(*)::text from information_schema.columns
      where table_schema='public' and table_name='promotions'
        and column_name='vat_minor'), '1'
  union all
  select 9, 'promotions carries vat_treatment',
    (select count(*)::text from information_schema.columns
      where table_schema='public' and table_name='promotions'
        and column_name='vat_treatment'), '1'
  union all
  select 10, 'settle_promotion was replaced and still runs as owner',
    (select p.prosecdef::text from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname='public' and p.proname='settle_promotion'), 'true'

  -- Who may change what
  union all
  select 11, 'a signed out visitor cannot change the VAT settings',
    has_function_privilege('anon',
      'public.set_vat_settings(boolean,text,date,text,text)', 'EXECUTE')::text,
    'false'
  union all
  select 12, 'but anyone may read the VAT number, as on any invoice',
    has_table_privilege('anon', 'public.vat_settings', 'SELECT')::text, 'true'

  -- Support questions
  union all
  select 13, 'support_questions exists',
    (select count(*)::text from information_schema.tables
      where table_schema='public' and table_name='support_questions'), '1'
  union all
  select 14, 'a signed out visitor may leave a question',
    has_function_privilege('anon',
      'public.log_support_question(text,text,text[],numeric,text)', 'EXECUTE')::text,
    'true'
  union all
  select 15, 'but cannot read any of them back',
    has_table_privilege('anon', 'public.support_questions', 'SELECT')::text, 'false'
  union all
  select 16, 'and cannot clear one',
    has_function_privilege('anon',
      'public.handle_support_question(uuid,text)', 'EXECUTE')::text, 'false'

  -- Row security actually on
  union all
  select 17, 'row security is on for vat_settings',
    (select relrowsecurity::text from pg_class
      where oid = 'public.vat_settings'::regclass), 'true'
  union all
  select 18, 'row security is on for vat_rates',
    (select relrowsecurity::text from pg_class
      where oid = 'public.vat_rates'::regclass), 'true'
  union all
  select 19, 'row security is on for support_questions',
    (select relrowsecurity::text from pg_class
      where oid = 'public.support_questions'::regclass), 'true'
)
select
  chk as "check",
  coalesce(got, '(null)') as got,
  case when got is not distinct from want then 'PASS' else 'FAIL, wanted ' || want end
    as result
from checks
order by ord;
