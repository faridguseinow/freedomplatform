-- Администратор клуба и владелец платформы в рабочем месте («Смена») видят открытые смены
-- сотрудников клуба вместе с кассой: начальная наличность, наличные, карта, ожидаемая касса.
-- Сотруднику функция недоступна — он по-прежнему видит деньги только после «Посчитать кассу».

create or replace function public.get_organization_open_shifts(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.is_platform_owner() or public.is_organization_admin(target_organization_id)) then
    raise exception 'You do not have access to this organization workspace.';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'shift', to_jsonb(es),
        'employee_full_name', p.full_name,
        'employee_email', p.email,
        'template_name', st.name,
        'summary', public.calculate_shift_summary(es.id)
      )
      order by es.opened_at desc
    )
    from public.employee_shifts es
    left join public.profiles p on p.id = es.employee_user_id
    left join public.shift_templates st on st.id = es.shift_template_id
    where es.organization_id = target_organization_id
      and es.status = 'open'
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.get_organization_open_shifts(uuid) from public, anon;
grant execute on function public.get_organization_open_shifts(uuid) to authenticated;
