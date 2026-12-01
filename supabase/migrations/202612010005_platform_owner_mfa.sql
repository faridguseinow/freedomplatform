-- Приложение-аутентификатор (Google Authenticator и др.) обязательно:
--   1) для владельца платформы — всегда: права владельца действуют только в сессии aal2;
--   2) для администраторов и сотрудников The Liga (organizations.mfa_required).
--
-- Владелец без подтверждённого второго фактора после входа попадает на страницу
-- подключения аутентификатора (get_my_mfa_requirement = true), а до прохождения кода
-- public.is_platform_owner() возвращает false — RLS и RPC не отдают ему данные платформы.

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and exists (
      select 1
      from public.platform_user_roles pur
      join public.profiles p on p.id = pur.user_id
      where pur.user_id = auth.uid()
        and pur.role = 'platform_owner'
        and p.is_active = true
    );
$$;

-- Отвечает до прохождения второго фактора (aal1), поэтому не опирается на is_platform_owner().
create or replace function public.get_my_mfa_requirement()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
      select 1
      from public.platform_user_roles pur
      join public.profiles p on p.id = pur.user_id
      where pur.user_id = auth.uid()
        and pur.role = 'platform_owner'
        and p.is_active = true
    )
    or exists (
      select 1
      from public.organization_memberships om
      join public.organizations o on o.id = om.organization_id
      join public.profiles p on p.id = om.user_id
      where om.user_id = auth.uid()
        and om.is_active = true
        and om.role in ('organization_admin', 'employee')
        and o.status = 'active'
        and o.mfa_required = true
        and p.is_active = true
    );
$$;

revoke all on function public.get_my_mfa_requirement() from public;
grant execute on function public.get_my_mfa_requirement() to authenticated;

-- Триггер organizations_restricted_update не пускает изменения без пользователя (миграции),
-- поэтому, как в 202611271002, он выключается только на эту команду внутри транзакции.
alter table public.organizations disable trigger organizations_restricted_update;

update public.organizations
set mfa_required = true
where slug = 'theliga'
  and mfa_required = false;

alter table public.organizations enable trigger organizations_restricted_update;
