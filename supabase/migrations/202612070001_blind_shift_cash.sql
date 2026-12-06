-- Сотрудник не видит выручку и сумму в кассе во время смены.
--
-- Раньше «Моя смена» всё время показывала ожидаемую кассу, наличные и карту за смену.
-- Теперь деньги смены сотрудник видит только при подсчёте кассы перед закрытием: кнопка
-- «Посчитать кассу» вызывает count_employee_shift_cash, и это действие пишется в журнал.
-- Администратор клуба и владелец платформы видят всё, как раньше.

-- 1. Сводка смены без денег — для сотрудника.
create or replace function public.shift_summary_without_money(summary jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(summary, '{}'::jsonb)
    - 'expected_cash_amount'
    - 'cash_sales_total'
    - 'card_transfer_sales_total'
    - 'paid_orders_total'
    - 'unpaid_orders_total'
    - 'payment_refused_total';
$$;

-- Итоги операционного дня без денег — для сотрудника.
create or replace function public.operational_day_without_money(day_row jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case when day_row is null or day_row = 'null'::jsonb then day_row else day_row
    - 'total_revenue'
    - 'cash_revenue'
    - 'card_transfer_revenue'
    - 'unpaid_total'
    - 'payment_refused_total'
    - 'total_orders'
    - 'paid_orders'
  end;
$$;

-- 2. Текущая смена: деньги видят только администратор клуба и владелец платформы.
create or replace function public.get_current_employee_shift_for_organization(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  shift_row public.employee_shifts;
  day_row public.operational_days;
  template_row public.shift_templates;
  can_see_money boolean;
  summary jsonb;
begin
  if not (
    public.is_platform_owner()
    or public.is_organization_admin(target_organization_id)
    or public.can_work_with_orders(target_organization_id)
  ) then
    raise exception 'You do not have access to this organization workspace.';
  end if;

  shift_row := public.current_employee_open_shift(target_organization_id);
  if shift_row.id is null then
    return null;
  end if;

  can_see_money := public.is_platform_owner() or public.is_organization_admin(target_organization_id);

  select * into day_row from public.operational_days where id = shift_row.operational_day_id;
  if shift_row.shift_template_id is not null then
    select * into template_row from public.shift_templates where id = shift_row.shift_template_id;
  end if;

  summary := public.calculate_shift_summary(shift_row.id);

  return jsonb_build_object(
    'shift', to_jsonb(shift_row),
    'operational_day', case when can_see_money then to_jsonb(day_row) else public.operational_day_without_money(to_jsonb(day_row)) end,
    'template', to_jsonb(template_row),
    'summary', case when can_see_money then summary else public.shift_summary_without_money(summary) end,
    'cash_hidden', not can_see_money,
    'accepted_handovers', coalesce((
      select jsonb_agg(to_jsonb(sh))
      from public.shift_handovers sh
      where sh.to_shift_id = shift_row.id
    ), '[]'::jsonb)
  );
end;
$$;

-- Старый вариант без организации: та же защита.
create or replace function public.get_current_employee_shift()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  shift_row public.employee_shifts;
  day_row public.operational_days;
  template_row public.shift_templates;
  can_see_money boolean;
  summary jsonb;
begin
  shift_row := public.current_employee_open_shift(null);
  if shift_row.id is null then
    return null;
  end if;

  can_see_money := public.is_platform_owner() or public.is_organization_admin(shift_row.organization_id);

  select * into day_row from public.operational_days where id = shift_row.operational_day_id;
  if shift_row.shift_template_id is not null then
    select * into template_row from public.shift_templates where id = shift_row.shift_template_id;
  end if;

  summary := public.calculate_shift_summary(shift_row.id);

  return jsonb_build_object(
    'shift', to_jsonb(shift_row),
    'operational_day', case when can_see_money then to_jsonb(day_row) else public.operational_day_without_money(to_jsonb(day_row)) end,
    'template', to_jsonb(template_row),
    'summary', case when can_see_money then summary else public.shift_summary_without_money(summary) end,
    'cash_hidden', not can_see_money,
    'accepted_handovers', coalesce((
      select jsonb_agg(to_jsonb(sh))
      from public.shift_handovers sh
      where sh.to_shift_id = shift_row.id
    ), '[]'::jsonb)
  );
end;
$$;

-- 3. Подсчёт кассы перед закрытием смены: полная сводка своей открытой смены + запись в журнал.
create or replace function public.count_employee_shift_cash(target_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  shift_row public.employee_shifts;
  summary jsonb;
begin
  select * into shift_row
  from public.employee_shifts
  where organization_id = target_organization_id
    and employee_user_id = auth.uid()
    and status = 'open'
  order by opened_at desc
  limit 1;

  if shift_row.id is null then raise exception 'Open shift was not found.'; end if;

  summary := public.calculate_shift_summary(shift_row.id);

  perform public.log_audit(
    shift_row.organization_id,
    'shift.cash_counted',
    'employee_shift',
    shift_row.id,
    jsonb_build_object(
      'expected_cash_amount', summary ->> 'expected_cash_amount',
      'cash_sales_total', summary ->> 'cash_sales_total',
      'card_transfer_sales_total', summary ->> 'card_transfer_sales_total'
    )
  );

  return summary;
end;
$$;

revoke execute on function public.count_employee_shift_cash(uuid) from public, anon;
grant execute on function public.count_employee_shift_cash(uuid) to authenticated;

-- 4. Сводку с деньгами напрямую больше не вызвать: только через функции выше
--    (они работают с правами владельца базы).
revoke execute on function public.calculate_shift_summary(uuid) from public, anon, authenticated;
revoke execute on function public.shift_summary_without_money(jsonb) from public, anon, authenticated;
revoke execute on function public.operational_day_without_money(jsonb) from public, anon, authenticated;
