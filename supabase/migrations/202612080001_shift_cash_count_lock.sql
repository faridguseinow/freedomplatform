-- «Посчитать кассу» = начало закрытия смены.
--
-- После нажатия сотрудник видит деньги смены (и после перезагрузки или перехода между
-- страницами — они больше не прячутся), но рабочее место блокируется: заказы, оплаты и
-- сессии от его имени больше не проходят. Остаётся только пересчитать кассу и закрыть смену.
-- Администратор клуба и владелец платформы работают как раньше (могут и принудительно закрыть смену).

alter table public.employee_shifts
  add column if not exists cash_counted_at timestamptz;

comment on column public.employee_shifts.cash_counted_at is
  'Когда сотрудник нажал «Посчитать кассу»: с этого момента смена закрывается, рабочее место заблокировано.';

-- 1. Подсчёт кассы: запоминаем время первого нажатия, отдаём полную сводку, пишем в журнал.
create or replace function public.count_employee_shift_cash(target_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  shift_row public.employee_shifts;
  summary jsonb;
  first_count boolean;
begin
  select * into shift_row
  from public.employee_shifts
  where organization_id = target_organization_id
    and employee_user_id = auth.uid()
    and status = 'open'
  order by opened_at desc
  limit 1
  for update;

  if shift_row.id is null then raise exception 'Open shift was not found.'; end if;

  first_count := shift_row.cash_counted_at is null;
  if first_count then
    perform set_config('app.shift_write', '1', true);
    update public.employee_shifts
    set cash_counted_at = now()
    where id = shift_row.id
    returning * into shift_row;
  end if;

  summary := public.calculate_shift_summary(shift_row.id);

  if first_count then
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
  end if;

  return summary;
end;
$$;

revoke execute on function public.count_employee_shift_cash(uuid) from public, anon;
grant execute on function public.count_employee_shift_cash(uuid) to authenticated;

-- 2. Текущая смена: после «Посчитать кассу» деньги видны и сотруднику.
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

  can_see_money := public.is_platform_owner()
    or public.is_organization_admin(target_organization_id)
    or shift_row.cash_counted_at is not null;

  select * into day_row from public.operational_days where id = shift_row.operational_day_id;
  if shift_row.shift_template_id is not null then
    select * into template_row from public.shift_templates where id = shift_row.shift_template_id;
  end if;

  summary := public.calculate_shift_summary(shift_row.id);

  return jsonb_build_object(
    'shift', to_jsonb(shift_row),
    'operational_day', case
      when public.is_platform_owner() or public.is_organization_admin(target_organization_id) then to_jsonb(day_row)
      else public.operational_day_without_money(to_jsonb(day_row))
    end,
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
  is_manager boolean;
  can_see_money boolean;
  summary jsonb;
begin
  shift_row := public.current_employee_open_shift(null);
  if shift_row.id is null then
    return null;
  end if;

  is_manager := public.is_platform_owner() or public.is_organization_admin(shift_row.organization_id);
  can_see_money := is_manager or shift_row.cash_counted_at is not null;

  select * into day_row from public.operational_days where id = shift_row.operational_day_id;
  if shift_row.shift_template_id is not null then
    select * into template_row from public.shift_templates where id = shift_row.shift_template_id;
  end if;

  summary := public.calculate_shift_summary(shift_row.id);

  return jsonb_build_object(
    'shift', to_jsonb(shift_row),
    'operational_day', case when is_manager then to_jsonb(day_row) else public.operational_day_without_money(to_jsonb(day_row)) end,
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

-- 3. Пока идёт подсчёт кассы, сотрудник не может менять заказы, оплаты и сессии.
create or replace function public.attach_shift_context()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  role_value public.app_role;
  shift_id uuid;
begin
  role_value := public.current_user_role();
  shift_id := public.current_employee_open_shift_id(new.organization_id);

  if role_value = 'employee' and shift_id is null then
    raise exception 'Open shift is required for employee operations.';
  end if;

  if role_value = 'employee' and exists (
    select 1
    from public.employee_shifts es
    where es.id = shift_id
      and es.cash_counted_at is not null
  ) then
    raise exception 'Cash count is in progress. Close the shift to continue working.';
  end if;

  if tg_table_name = 'orders' then
    if tg_op = 'INSERT' and new.opened_shift_id is null then
      new.opened_shift_id := shift_id;
    elsif tg_op = 'UPDATE'
      and new.status in ('paid', 'payment_refused', 'moved', 'cancelled')
      and old.status is distinct from new.status
      and new.closed_shift_id is null
    then
      new.closed_shift_id := shift_id;
    end if;
  elsif tg_table_name = 'payments' then
    if tg_op = 'INSERT' and new.shift_id is null then
      new.shift_id := shift_id;
    end if;
  elsif tg_table_name = 'timed_sessions' then
    if tg_op = 'INSERT' and new.started_shift_id is null then
      new.started_shift_id := shift_id;
    elsif tg_op = 'UPDATE'
      and new.status = 'completed'
      and old.status is distinct from new.status
      and new.ended_shift_id is null
    then
      new.ended_shift_id := shift_id;
    end if;
  elsif tg_table_name = 'order_adjustment_requests' then
    if tg_op = 'INSERT' and new.shift_id is null then
      new.shift_id := shift_id;
    end if;
  end if;

  return new;
end;
$$;
