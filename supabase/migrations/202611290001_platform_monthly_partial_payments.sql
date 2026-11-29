-- Freedom Platform monthly payments:
-- * one calendar month per payment, paid in one or several parts up to the monthly fee
-- * every payment is also written to finance_transactions so it shows in Expenses

drop index if exists public.platform_share_payments_active_billing_period_key;

create index if not exists platform_share_payments_billing_period_idx
on public.platform_share_payments (organization_id, billing_period_start, billing_period_end);

create or replace function public.platform_month_label(target_month date)
returns text
language sql
immutable
set search_path = public
as $$
  select (array['Yanvar','Fevral','Mart','Aprel','May','İyun','İyul','Avqust','Sentyabr','Oktyabr','Noyabr','Dekabr'])[
    extract(month from target_month)::int
  ] || ' ' || extract(year from target_month)::int::text
$$;

create or replace function public.insert_platform_payment_expense(payment_row public.platform_share_payments)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  platform_category_id uuid;
  payment_title text;
begin
  if exists (
    select 1 from public.finance_transactions
    where source_type = 'platform_share' and source_id = payment_row.id
  ) then
    return;
  end if;

  select id into platform_category_id
  from public.finance_categories
  where organization_id = payment_row.organization_id
    and system_code = 'platform_share_payment'
  order by is_active desc, sort_order
  limit 1;

  payment_title := 'Freedom Platform ödənişi — ' || public.platform_month_label(payment_row.billing_period_start);
  if nullif(btrim(payment_row.reference), '') is not null then
    payment_title := payment_title || ' (' || btrim(payment_row.reference) || ')';
  end if;

  perform set_config('app.finance_write', '1', true);

  insert into public.finance_transactions (
    organization_id, transaction_type, category_id, source_type, source_id, title,
    amount, paid_amount, status, payment_method, accrual_date, paid_date, reference,
    description, affects_profit, affects_cash_flow, eligible_for_platform_share_deduction, created_by
  )
  values (
    payment_row.organization_id, 'platform_share_payment', platform_category_id, 'platform_share',
    payment_row.id, payment_title, payment_row.amount, payment_row.amount, 'paid',
    payment_row.payment_method, payment_row.payment_date, payment_row.payment_date,
    'platform-payment:' || payment_row.id::text, payment_row.comment, false, true, false,
    coalesce(auth.uid(), payment_row.marked_sent_by)
  );
end;
$$;

revoke all on function public.insert_platform_payment_expense(public.platform_share_payments) from public, anon, authenticated;

create or replace function public.report_platform_period_payment(
  target_organization_id uuid,
  target_period_start date,
  target_period_end date,
  target_amount numeric,
  target_payment_method public.finance_payment_method,
  target_payment_date date,
  target_reference text default null,
  target_comment text default null
)
returns public.platform_share_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  payment_row public.platform_share_payments;
  monthly_fee numeric(14,2);
  already_paid numeric(14,2);
begin
  if not public.is_organization_admin(target_organization_id) then
    raise exception 'Only organization admins can register platform payments.';
  end if;
  if target_amount is null or target_amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;
  if target_period_start is null
    or target_period_end is null
    or extract(day from target_period_start) <> 1
    or target_period_end <> (date_trunc('month', target_period_start) + interval '1 month - 1 day')::date
  then
    raise exception 'Platform payment period must cover a full calendar month.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(target_organization_id::text, 0));

  select coalesce(s.monthly_platform_fee, 0) into monthly_fee
  from public.organization_finance_settings s
  where s.organization_id = target_organization_id;

  select coalesce(sum(p.amount), 0) into already_paid
  from public.platform_share_payments p
  where p.organization_id = target_organization_id
    and p.status <> 'rejected'
    and p.billing_period_start <= target_period_end
    and p.billing_period_end >= target_period_start;

  if coalesce(monthly_fee, 0) > 0 then
    if already_paid >= monthly_fee then
      raise exception 'This month is already fully paid.';
    end if;
    if already_paid + target_amount > monthly_fee then
      raise exception 'Payment exceeds the remaining amount for this month: %.', monthly_fee - already_paid;
    end if;
  end if;

  perform set_config('app.finance_write', '1', true);

  insert into public.platform_share_payments (
    organization_id, accrual_id, billing_period_start, billing_period_end, amount,
    payment_method, payment_date, reference, marked_sent_by, marked_sent_at,
    confirmed_received_at, status, comment
  )
  values (
    target_organization_id, null, target_period_start, target_period_end, target_amount,
    target_payment_method, coalesce(target_payment_date, current_date), target_reference, auth.uid(), now(),
    now(), 'confirmed', target_comment
  )
  returning * into payment_row;

  perform public.insert_platform_payment_expense(payment_row);

  perform public.finance_log(
    target_organization_id,
    'finance.platform_period_payment_recorded',
    'platform_share_payment',
    payment_row.id,
    null,
    to_jsonb(payment_row)
  );

  return payment_row;
end;
$$;

-- Backfill: payments made in the current open period that never reached Expenses.
do $$
declare
  payment_row public.platform_share_payments;
begin
  for payment_row in
    select p.*
    from public.platform_share_payments p
    join public.organizations o on o.id = p.organization_id
    where o.name = 'The Liga'
      and p.status = 'confirmed'
      and (
        (p.billing_period_start = date '2026-10-16' and p.billing_period_end = date '2026-10-31' and p.payment_date = date '2026-11-02')
        or (p.billing_period_start = date '2026-11-01' and p.billing_period_end = date '2026-11-30' and p.payment_date = date '2026-11-30')
      )
  loop
    perform public.insert_platform_payment_expense(payment_row);
  end loop;
end;
$$;
