-- Акции на места с таймером.
--
-- Владелец организации задаёт акцию: скидку в процентах или свою цену за час, часы действия
-- (например, 10:00–17:00), дни недели и, если нужно, даты (с 10 по 31 декабря). Без дат акция
-- повторяется каждый день. Места выбираются вручную — только места с таймером.
--
-- Цена считается поминутно: каждая оплачиваемая минута сессии (от начала сессии) стоит по
-- тарифу той минуты. Если сессия началась в 16:30, а акция до 17:00, со скидкой идут только
-- первые 30 минут. Если подходят несколько акций, берётся самая низкая цена.
-- Та же формула — в src/features/employee/workspace/billing.ts.

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  discount_type text not null check (discount_type in ('percent', 'fixed_rate')),
  discount_value numeric(12,2) not null check (discount_value >= 0),
  start_time time not null,
  end_time time not null,
  days_of_week smallint[] not null default '{1,2,3,4,5,6,7}',
  starts_on date,
  ends_on date,
  place_ids uuid[] not null default '{}',
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promotions_percent_range check (discount_type <> 'percent' or discount_value between 1 and 100),
  constraint promotions_days_valid check (cardinality(days_of_week) > 0 and days_of_week <@ '{1,2,3,4,5,6,7}'::smallint[]),
  constraint promotions_dates_order check (starts_on is null or ends_on is null or ends_on >= starts_on)
);

create index if not exists promotions_organization_idx on public.promotions (organization_id) where is_active;

alter table public.promotions enable row level security;

drop policy if exists "Promotions are readable by org members" on public.promotions;
create policy "Promotions are readable by org members" on public.promotions
  for select using (public.is_platform_owner() or public.is_organization_member(organization_id));

drop policy if exists "Promotions are insertable by org admins" on public.promotions;
create policy "Promotions are insertable by org admins" on public.promotions
  for insert with check (public.is_platform_owner() or public.is_organization_admin(organization_id));

drop policy if exists "Promotions are updatable by org admins" on public.promotions;
create policy "Promotions are updatable by org admins" on public.promotions
  for update using (public.is_platform_owner() or public.is_organization_admin(organization_id))
  with check (public.is_platform_owner() or public.is_organization_admin(organization_id));

drop policy if exists "Promotions are deletable by org admins" on public.promotions;
create policy "Promotions are deletable by org admins" on public.promotions
  for delete using (public.is_platform_owner() or public.is_organization_admin(organization_id));

-- Проверка мест и запись в журнал действий.
create or replace function public.promotions_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.organization_id <> old.organization_id then
    raise exception 'Promotion organization cannot be changed.';
  end if;

  new.name := btrim(new.name);
  new.place_ids := coalesce((select array_agg(distinct x) from unnest(new.place_ids) x), '{}');
  new.days_of_week := (select array_agg(distinct d order by d) from unnest(new.days_of_week) d);
  new.updated_at := now();

  if exists (
    select 1
    from unnest(new.place_ids) as pid
    where not exists (
      select 1 from public.places p
      where p.id = pid and p.organization_id = new.organization_id and p.has_timer
    )
  ) then
    raise exception 'Promotions can only include timed places of this organization.';
  end if;

  return new;
end;
$$;

drop trigger if exists promotions_before_write on public.promotions;
create trigger promotions_before_write
  before insert or update on public.promotions
  for each row execute function public.promotions_before_write();

create or replace function public.promotions_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data public.promotions;
begin
  row_data := case when tg_op = 'DELETE' then old else new end;
  perform public.log_audit(
    row_data.organization_id,
    case tg_op when 'INSERT' then 'promotion.created' when 'UPDATE' then 'promotion.updated' else 'promotion.deleted' end,
    'promotion',
    row_data.id,
    jsonb_build_object(
      'name', row_data.name,
      'discount_type', row_data.discount_type,
      'discount_value', row_data.discount_value,
      'start_time', row_data.start_time,
      'end_time', row_data.end_time,
      'starts_on', row_data.starts_on,
      'ends_on', row_data.ends_on,
      'days_of_week', row_data.days_of_week,
      'places', cardinality(row_data.place_ids),
      'is_active', row_data.is_active
    )
  );
  return null;
end;
$$;

drop trigger if exists promotions_audit on public.promotions;
create trigger promotions_audit
  after insert or update or delete on public.promotions
  for each row execute function public.promotions_audit();

-- Цена часа на месте в данный момент с учётом акций (самая низкая из подходящих).
create or replace function public.promotion_hourly_rate(
  target_place_id uuid,
  target_organization_id uuid,
  base_rate numeric,
  at_time timestamptz,
  time_zone text
)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  with local_moment as (
    select (at_time at time zone coalesce(nullif(time_zone, ''), 'Asia/Baku')) as lt
  )
  select coalesce(
    min(
      case
        when p.discount_type = 'percent' then base_rate * (100 - p.discount_value) / 100
        else p.discount_value
      end
    ),
    base_rate
  )
  from public.promotions p, local_moment l
  where p.organization_id = target_organization_id
    and p.is_active
    and target_place_id = any(p.place_ids)
    and (p.starts_on is null or l.lt::date >= p.starts_on)
    and (p.ends_on is null or l.lt::date <= p.ends_on)
    and extract(isodow from l.lt)::smallint = any(p.days_of_week)
    and case
      when p.start_time < p.end_time then l.lt::time >= p.start_time and l.lt::time < p.end_time
      else l.lt::time >= p.start_time or l.lt::time < p.end_time
    end;
$$;

-- Завершение сессии: та же логика минут, что в 202612040001, плюс поминутная цена по акциям.
create or replace function public.complete_timed_session(target_session_id uuid)
returns public.timed_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  session_row public.timed_sessions;
  current_pause_seconds integer;
  paused_seconds integer;
  elapsed_seconds numeric;
  raw_actual integer;
  actual integer;
  billable integer;
  chargeable_billable integer;
  combo_included_minutes numeric(14,3) := 0;
  previously_applied_minutes numeric(14,3) := 0;
  applied_included_minutes integer := 0;
  amount numeric(14,2);
  base_amount numeric(14,2);
  existing_item_id uuid;
  opening_day_mode boolean;
  billing_grace_minutes constant integer := 10;
  org_time_zone text;
  has_promotions boolean := false;
begin
  select * into session_row from public.timed_sessions where id = target_session_id for update;
  if session_row.id is null then raise exception 'Timed session was not found.'; end if;
  if not public.can_work_with_orders(session_row.organization_id) then raise exception 'You do not have access to this session.'; end if;
  if session_row.status = 'completed' then return session_row; end if;
  if session_row.status <> 'active' then raise exception 'Only active sessions can be completed.'; end if;

  opening_day_mode := public.is_opening_day_shift(
    coalesce(session_row.started_shift_id, public.current_employee_open_shift_id(session_row.organization_id))
  );
  current_pause_seconds := case
    when session_row.paused_at is null then 0
    else greatest(0, floor(extract(epoch from (now() - session_row.paused_at)))::integer)
  end;
  paused_seconds := session_row.total_paused_seconds + current_pause_seconds;
  elapsed_seconds := greatest(0, extract(epoch from (now() - session_row.started_at)) - paused_seconds);
  raw_actual := greatest(1, ceil(elapsed_seconds / 60.0)::integer);
  actual := case
    when session_row.planned_minutes is not null and raw_actual >= session_row.planned_minutes
      then session_row.planned_minutes
    else raw_actual
  end;

  if opening_day_mode then
    billable := actual;
  elsif session_row.planned_minutes is not null and raw_actual >= session_row.planned_minutes then
    -- Заказанное время вышло: платят ровно за заказанное, без округления шагами.
    billable := greatest(session_row.planned_minutes, session_row.minimum_minutes_snapshot);
  elsif actual <= session_row.minimum_minutes_snapshot + billing_grace_minutes then
    billable := session_row.minimum_minutes_snapshot;
  else
    billable := session_row.minimum_minutes_snapshot
      + ceil(
        (actual - session_row.minimum_minutes_snapshot - billing_grace_minutes)::numeric
        / session_row.billing_step_minutes_snapshot
      )::integer * session_row.billing_step_minutes_snapshot;
  end if;

  select coalesce(sum(coalesce(occ.included_minutes, 0)::numeric * occ.quantity * oi.quantity), 0)
  into combo_included_minutes
  from public.order_combo_components occ
  join public.order_items oi on oi.id = occ.order_item_id
  where oi.order_id = session_row.order_id
    and oi.status = 'active'
    and oi.item_type = 'combo'
    and occ.component_type = 'service'
    and occ.included_minutes is not null;

  select coalesce(sum(coalesce(
    nullif(oi.metadata ->> 'combo_included_minutes_applied', '')::numeric,
    greatest(
      0,
      coalesce(nullif(oi.metadata ->> 'billable_minutes', '')::numeric, 0)
        - coalesce(nullif(oi.metadata ->> 'chargeable_billable_minutes', '')::numeric, 0)
    )
  )), 0)
  into previously_applied_minutes
  from public.order_items oi
  where oi.order_id = session_row.order_id
    and oi.status = 'active'
    and oi.item_type = 'timed_session'
    and oi.timed_session_id <> session_row.id;

  applied_included_minutes := case
    when opening_day_mode then 0
    else least(
      billable,
      greatest(0, ceil(combo_included_minutes - previously_applied_minutes)::integer)
    )
  end;
  chargeable_billable := greatest(0, billable - applied_included_minutes);
  base_amount := round((session_row.hourly_rate_snapshot * chargeable_billable / 60.0)::numeric, 2);

  select exists (
    select 1 from public.promotions p
    where p.organization_id = session_row.organization_id
      and p.is_active
      and session_row.place_id = any(p.place_ids)
  ) into has_promotions;

  if opening_day_mode then
    amount := 0;
  elsif has_promotions and chargeable_billable > 0 then
    select timezone into org_time_zone from public.organizations where id = session_row.organization_id;
    -- Минуты, подаренные комбо, — первые; дальше каждая минута по своему тарифу.
    select round((sum(public.promotion_hourly_rate(
      session_row.place_id,
      session_row.organization_id,
      session_row.hourly_rate_snapshot,
      session_row.started_at + make_interval(mins => minute_index),
      org_time_zone
    )) / 60.0)::numeric, 2)
    into amount
    from generate_series(applied_included_minutes, billable - 1) as minute_index;
    amount := coalesce(amount, 0);
  else
    amount := base_amount;
  end if;

  perform set_config('app.order_write', '1', true);

  update public.timed_sessions
  set status = 'completed', paused_at = null, total_paused_seconds = paused_seconds,
      ended_at = now(), actual_minutes = actual, billable_minutes = billable,
      calculated_amount = amount, ended_by = auth.uid(), updated_at = now()
  where id = session_row.id
  returning * into session_row;

  select id into existing_item_id
  from public.order_items
  where timed_session_id = session_row.id
  limit 1;

  if existing_item_id is null then
    insert into public.order_items (
      organization_id, order_id, item_type, timed_session_id, name_snapshot,
      description_snapshot, quantity, unit_price, total_price, metadata, added_by
    ) values (
      session_row.organization_id, session_row.order_id, 'timed_session', session_row.id,
      session_row.place_name_snapshot, session_row.service_name_snapshot, 1, amount, amount,
      jsonb_build_object(
        'actual_minutes', actual,
        'raw_actual_minutes', raw_actual,
        'billable_minutes', billable,
        'chargeable_billable_minutes', chargeable_billable,
        'combo_included_minutes', combo_included_minutes,
        'combo_included_minutes_applied', applied_included_minutes,
        'hourly_rate', session_row.hourly_rate_snapshot,
        'billing_grace_minutes', billing_grace_minutes,
        'planned_minutes', session_row.planned_minutes,
        'paused_seconds', paused_seconds,
        'opening_day_mode', opening_day_mode,
        'base_amount', case when opening_day_mode then 0 else base_amount end,
        'promotion_discount', case when opening_day_mode then 0 else greatest(0, base_amount - amount) end
      ),
      auth.uid()
    );
  end if;

  perform public.recalculate_order_totals(session_row.order_id);
  perform public.log_audit(
    session_row.organization_id,
    'session.completed',
    'timed_session',
    session_row.id,
    jsonb_build_object(
      'order_id', session_row.order_id,
      'amount', amount,
      'base_amount', case when opening_day_mode then 0 else base_amount end,
      'actual_minutes', actual,
      'raw_actual_minutes', raw_actual,
      'billable_minutes', billable,
      'chargeable_billable_minutes', chargeable_billable,
      'combo_included_minutes', combo_included_minutes,
      'combo_included_minutes_applied', applied_included_minutes,
      'billing_grace_minutes', billing_grace_minutes,
      'planned_minutes', session_row.planned_minutes,
      'paused_seconds', paused_seconds,
      'opening_day_mode', opening_day_mode
    )
  );

  return session_row;
end;
$$;

-- Служебные функции вызывает только сервер (триггеры и complete_timed_session).
revoke execute on function public.promotion_hourly_rate(uuid, uuid, numeric, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.promotions_before_write() from public, anon, authenticated;
revoke execute on function public.promotions_audit() from public, anon, authenticated;
