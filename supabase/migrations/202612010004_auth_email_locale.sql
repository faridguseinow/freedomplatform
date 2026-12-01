-- Язык и имя в письмах Supabase Auth.
-- Шаблоны писем (приглашение, восстановление пароля и др.) читают .Data.locale и .Data.full_name —
-- это user_metadata в auth.users. Профиль (public.profiles) — источник правды: при его изменении
-- копируем язык и имя в метаданные, чтобы письмо «Забыли пароль?» пришло на языке человека
-- и с его именем.

create or replace function public.sync_profile_to_auth_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patch jsonb := '{}'::jsonb;
begin
  if new.preferred_locale in ('az', 'ru', 'en') then
    v_patch := v_patch || jsonb_build_object('locale', new.preferred_locale);
  end if;
  if nullif(btrim(coalesce(new.full_name, '')), '') is not null then
    v_patch := v_patch || jsonb_build_object('full_name', btrim(new.full_name));
  end if;

  if v_patch <> '{}'::jsonb then
    update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || v_patch
    where id = new.id
      and (coalesce(raw_user_meta_data, '{}'::jsonb) @> v_patch) is not true;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_profile_to_auth_metadata() from public, anon, authenticated;

drop trigger if exists profiles_sync_auth_metadata on public.profiles;
create trigger profiles_sync_auth_metadata
  after insert or update of preferred_locale, full_name on public.profiles
  for each row
  execute function public.sync_profile_to_auth_metadata();

-- Уже существующие аккаунты.
update auth.users u
set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb)
  || case when p.preferred_locale in ('az', 'ru', 'en') then jsonb_build_object('locale', p.preferred_locale) else '{}'::jsonb end
  || case when nullif(btrim(coalesce(p.full_name, '')), '') is not null then jsonb_build_object('full_name', btrim(p.full_name)) else '{}'::jsonb end
from public.profiles p
where p.id = u.id;
