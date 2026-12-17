-- Зарплата по сменам (первая смена, вторая смена), по тому же принципу, что оплата Freedom Platform:
--   * у каждой смены есть зарплата в месяц; она действует с выбранного месяца и дальше;
--   * платить можно частями, остаток за месяц считается сам: 400 − 100 = 300;
--   * каждая выплата сразу становится расходом в категории «Зарплата».
-- Выплаченная сумма берётся из самого расхода: если его изменить или удалить в «Расходах»,
-- остаток зарплаты пересчитается без дополнительных действий.

create table if not exists public.salary_rates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  shift_template_id uuid not null references public.shift_templates(id) on delete cascade,
  effective_from date not null,
  monthly_amount numeric(14,2) not null check (monthly_amount >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint salary_rates_month_start_check check (extract(day from effective_from) = 1),
  constraint salary_rates_template_month_key unique (shift_template_id, effective_from)
);

create index if not exists salary_rates_organization_idx on public.salary_rates (organization_id);

create table if not exists public.salary_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  shift_template_id uuid not null references public.shift_templates(id) on delete cascade,
  salary_month date not null,
  transaction_id uuid not null unique references public.finance_transactions(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint salary_payments_month_start_check check (extract(day from salary_month) = 1)
);

create index if not exists salary_payments_organization_idx on public.salary_payments (organization_id);
create index if not exists salary_payments_template_month_idx on public.salary_payments (shift_template_id, salary_month);

-- Таблицы закрыты полностью: чтение и запись только через функции ниже.
alter table public.salary_rates enable row level security;
alter table public.salary_payments enable row level security;
revoke all on public.salary_rates from public, anon, authenticated;
revoke all on public.salary_payments from public, anon, authenticated;

-- Проверка смены, месяца и суммы. Возвращает остаток зарплаты за месяц до новой выплаты.
create or replace function public.salary_month_remaining(
  target_organization_id uuid,
  target_shift_template_id uuid,
  target_month date
)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rate numeric(14,2);
  paid numeric(14,2);
begin
  if target_month is null or extract(day from target_month) <> 1 then
    raise exception 'Salary month is invalid.';
  end if;

  select r.monthly_amount into rate
  from public.salary_rates r
  where r.organization_id = target_organization_id
    and r.shift_template_id = target_shift_template_id
    and r.effective_from <= target_month
  order by r.effective_from desc
  limit 1;

  if coalesce(rate, 0) <= 0 then
    raise exception 'Salary is not set for this shift and month.';
  end if;

  select coalesce(sum(ft.amount), 0) into paid
  from public.salary_payments sp
  join public.finance_transactions ft on ft.id = sp.transaction_id
  where sp.shift_template_id = target_shift_template_id
    and sp.salary_month = target_month
    and ft.status <> 'cancelled';

  return greatest(rate - paid, 0);
end;
$$;

revoke all on function public.salary_month_remaining(uuid, uuid, date) from public, anon, authenticated;

create or replace function public.get_salary_overview(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_organization_admin(target_organization_id) then
    raise exception 'Only organization admins can manage salaries.';
  end if;

  return jsonb_build_object(
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'shift_template_id', r.shift_template_id,
        'effective_from', r.effective_from,
        'monthly_amount', r.monthly_amount
      ) order by r.effective_from)
      from public.salary_rates r
      where r.organization_id = target_organization_id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'transaction_id', ft.id,
        'shift_template_id', sp.shift_template_id,
        'salary_month', sp.salary_month,
        'title', ft.title,
        'amount', ft.amount,
        'paid_date', coalesce(ft.paid_date, ft.accrual_date),
        'payment_method', ft.payment_method,
        'recipient', ft.recipient_or_supplier
      ) order by coalesce(ft.paid_date, ft.accrual_date) desc, ft.created_at desc)
      from public.salary_payments sp
      join public.finance_transactions ft on ft.id = sp.transaction_id
      where sp.organization_id = target_organization_id
        and ft.status <> 'cancelled'
    ), '[]'::jsonb),
    -- Зарплатные расходы без смены, начиная с первого месяца, за который назначена зарплата.
    'unassigned', coalesce((
      select jsonb_agg(jsonb_build_object(
        'transaction_id', ft.id,
        'title', ft.title,
        'amount', ft.amount,
        'paid_date', coalesce(ft.paid_date, ft.accrual_date),
        'payment_method', ft.payment_method
      ) order by coalesce(ft.paid_date, ft.accrual_date) desc, ft.created_at desc)
      from public.finance_transactions ft
      join public.finance_categories c on c.id = ft.category_id
      where ft.organization_id = target_organization_id
        and ft.transaction_type = 'expense'
        and ft.source_type = 'manual'
        and ft.status <> 'cancelled'
        and c.system_code = 'salary'
        and ft.accrual_date >= (
          select min(r.effective_from) from public.salary_rates r
          where r.organization_id = target_organization_id
        )
        and not exists (select 1 from public.salary_payments sp where sp.transaction_id = ft.id)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.set_shift_salary(
  target_organization_id uuid,
  target_shift_template_id uuid,
  target_from_month date,
  target_monthly_amount numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_organization_admin(target_organization_id) then
    raise exception 'Only organization admins can manage salaries.';
  end if;
  if target_from_month is null or extract(day from target_from_month) <> 1 then
    raise exception 'Salary month is invalid.';
  end if;
  if target_monthly_amount is null or target_monthly_amount < 0 then
    raise exception 'Salary amount is invalid.';
  end if;
  if not exists (
    select 1 from public.shift_templates st
    where st.id = target_shift_template_id and st.organization_id = target_organization_id
  ) then
    raise exception 'Shift template was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('salary:' || target_shift_template_id::text, 0));

  -- «С этого месяца и дальше»: более поздние значения заменяются новым.
  delete from public.salary_rates
  where shift_template_id = target_shift_template_id
    and effective_from >= target_from_month;

  insert into public.salary_rates (organization_id, shift_template_id, effective_from, monthly_amount, created_by)
  values (target_organization_id, target_shift_template_id, target_from_month, target_monthly_amount, auth.uid());

  perform public.finance_log(
    target_organization_id,
    'finance.salary_rate_set',
    'shift_template',
    target_shift_template_id,
    null,
    jsonb_build_object('amount', target_monthly_amount, 'effective_from', target_from_month)
  );
end;
$$;

create or replace function public.pay_shift_salary(
  target_request_id uuid,
  target_organization_id uuid,
  target_shift_template_id uuid,
  target_month date,
  target_amount numeric,
  target_payment_method public.finance_payment_method,
  target_paid_date date,
  target_recipient text default null,
  target_reference text default null,
  target_description text default null
)
returns public.finance_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  transaction_row public.finance_transactions;
  template_name text;
  salary_category_id uuid;
  remaining numeric(14,2);
  note text := coalesce(nullif(btrim(target_reference), ''), nullif(btrim(target_recipient), ''));
begin
  if not public.is_organization_admin(target_organization_id) then
    raise exception 'Only organization admins can manage salaries.';
  end if;
  if target_request_id is null then
    raise exception 'Salary payment is invalid.';
  end if;
  if target_amount is null or target_amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  select st.name into template_name
  from public.shift_templates st
  where st.id = target_shift_template_id and st.organization_id = target_organization_id;
  if template_name is null then
    raise exception 'Shift template was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('salary:' || target_shift_template_id::text, 0));

  -- Повторная отправка той же формы не создаёт вторую выплату.
  select ft.* into transaction_row
  from public.salary_payments sp
  join public.finance_transactions ft on ft.id = sp.transaction_id
  where sp.id = target_request_id and sp.organization_id = target_organization_id;
  if transaction_row.id is not null then
    return transaction_row;
  end if;

  remaining := public.salary_month_remaining(target_organization_id, target_shift_template_id, target_month);
  if target_amount > remaining then
    raise exception 'Salary payment exceeds the remaining amount for this month.';
  end if;

  perform public.seed_standard_finance_categories(target_organization_id);
  select c.id into salary_category_id
  from public.finance_categories c
  where c.organization_id = target_organization_id
    and c.system_code = 'salary'
    and c.transaction_type = 'expense'
  order by c.is_active desc, c.sort_order
  limit 1;

  select * into transaction_row
  from public.create_expense(
    target_organization_id => target_organization_id,
    target_title => 'Əməkhaqqı — ' || btrim(template_name) || ' — ' || public.platform_month_label(target_month)
      || coalesce(' (' || note || ')', ''),
    target_amount => target_amount,
    target_category_id => salary_category_id,
    target_payment_method => target_payment_method,
    target_accrual_date => coalesce(target_paid_date, current_date),
    target_paid_date => coalesce(target_paid_date, current_date),
    target_recipient_or_supplier => nullif(btrim(target_recipient), ''),
    target_description => nullif(btrim(target_description), ''),
    target_source_type => 'manual',
    target_source_id => target_request_id
  );

  insert into public.salary_payments (id, organization_id, shift_template_id, salary_month, transaction_id, created_by)
  values (target_request_id, target_organization_id, target_shift_template_id, target_month, transaction_row.id, auth.uid());

  return transaction_row;
end;
$$;

-- Уже записанный зарплатный расход относим к смене и месяцу. Сам расход не меняется.
create or replace function public.assign_salary_expense(
  target_transaction_id uuid,
  target_shift_template_id uuid,
  target_month date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  transaction_row public.finance_transactions;
  remaining numeric(14,2);
begin
  select * into transaction_row from public.finance_transactions where id = target_transaction_id for update;
  if transaction_row.id is null then raise exception 'Expense was not found.'; end if;
  if not public.is_organization_admin(transaction_row.organization_id) then
    raise exception 'Only organization admins can manage salaries.';
  end if;
  if transaction_row.transaction_type <> 'expense'
    or transaction_row.source_type <> 'manual'
    or transaction_row.status = 'cancelled'
    or exists (select 1 from public.salary_payments sp where sp.transaction_id = transaction_row.id)
    or not exists (
      select 1 from public.finance_categories c
      where c.id = transaction_row.category_id and c.system_code = 'salary'
    )
  then
    raise exception 'This expense cannot be assigned to a salary.';
  end if;
  if not exists (
    select 1 from public.shift_templates st
    where st.id = target_shift_template_id and st.organization_id = transaction_row.organization_id
  ) then
    raise exception 'Shift template was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('salary:' || target_shift_template_id::text, 0));

  remaining := public.salary_month_remaining(transaction_row.organization_id, target_shift_template_id, target_month);
  if transaction_row.amount > remaining then
    raise exception 'Salary payment exceeds the remaining amount for this month.';
  end if;

  insert into public.salary_payments (organization_id, shift_template_id, salary_month, transaction_id, created_by)
  values (transaction_row.organization_id, target_shift_template_id, target_month, transaction_row.id, auth.uid());

  perform public.finance_log(
    transaction_row.organization_id,
    'finance.salary_expense_assigned',
    'finance_transaction',
    transaction_row.id,
    null,
    jsonb_build_object('amount', transaction_row.amount, 'title', transaction_row.title, 'salary_month', target_month)
  );
end;
$$;

revoke execute on function public.get_salary_overview(uuid) from public, anon;
revoke execute on function public.set_shift_salary(uuid, uuid, date, numeric) from public, anon;
revoke execute on function public.pay_shift_salary(uuid, uuid, uuid, date, numeric, public.finance_payment_method, date, text, text, text) from public, anon;
revoke execute on function public.assign_salary_expense(uuid, uuid, date) from public, anon;
grant execute on function public.get_salary_overview(uuid) to authenticated;
grant execute on function public.set_shift_salary(uuid, uuid, date, numeric) to authenticated;
grant execute on function public.pay_shift_salary(uuid, uuid, uuid, date, numeric, public.finance_payment_method, date, text, text, text) to authenticated;
grant execute on function public.assign_salary_expense(uuid, uuid, date) to authenticated;

-- The Liga: 400 ₼ в месяц первой и второй смене, начиная с декабря 2026.
insert into public.salary_rates (organization_id, shift_template_id, effective_from, monthly_amount)
select st.organization_id, st.id, date '2026-12-01', 400
from public.shift_templates st
join public.organizations o on o.id = st.organization_id
where o.slug = 'theliga'
  and st.is_active
  and st.name in ('Birinci növbə', 'İkinci növbə')
on conflict (shift_template_id, effective_from) do nothing;

notify pgrst, 'reload schema';
