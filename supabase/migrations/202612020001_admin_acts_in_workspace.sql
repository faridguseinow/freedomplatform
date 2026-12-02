-- Рабочее место клуба:
--   * администратор клуба может работать и без своей смены (сделать за сотрудника): его заказы,
--     оплаты, сессии и долги попадают в открытую смену клуба — касса смены сходится;
--   * владелец платформы только смотрит: операции с заказами ему недоступны на сервере.
-- Кто именно сделал действие, по-прежнему видно в журнале действий (audit_logs.actor_user_id).

-- 1. Смена для операций: своя открытая смена, а у администратора клуба без смены —
--    последняя открытая смена клуба. Используется триггером attach_shift_context и функциями
--    оплат, сессий и долгов.
create or replace function public.current_employee_open_shift_id(target_organization_id uuid default null)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (public.current_employee_open_shift(target_organization_id)).id,
    case
      when target_organization_id is not null
        and not public.is_platform_owner()
        and public.is_organization_admin(target_organization_id)
      then (
        select es.id
        from public.employee_shifts es
        where es.organization_id = target_organization_id
          and es.status = 'open'
        order by es.opened_at desc
        limit 1
      )
    end
  );
$$;

-- 2. Журнал действий хранит смену самого автора (как раньше), а не смену сотрудника.
create or replace function public.log_audit(
  target_organization_id uuid,
  target_action text,
  target_entity_type text,
  target_entity_id uuid default null,
  target_metadata jsonb default '{}'::jsonb
)
returns public.audit_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  log_row public.audit_logs;
begin
  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id,
    metadata,
    shift_id
  )
  values (
    target_organization_id,
    auth.uid(),
    target_action,
    target_entity_type,
    target_entity_id,
    coalesce(target_metadata, '{}'::jsonb),
    (public.current_employee_open_shift(target_organization_id)).id
  )
  returning * into log_row;

  return log_row;
end;
$$;

-- 3. Заказы, оплаты и сессии администратора тоже привязываются к смене клуба.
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

-- 4. Владелец платформы — только просмотр рабочего места: все операции с заказами
--    (create_order, оплаты, сессии, переносы, долги) проверяют эту функцию.
create or replace function public.can_work_with_orders(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_platform_owner()
    and public.is_organization_member(target_organization_id);
$$;
