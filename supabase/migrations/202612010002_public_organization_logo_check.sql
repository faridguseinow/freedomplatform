-- Логотип клуба на странице входа (до авторизации) не открывался:
-- политика проверяла public.organizations с правами anon, а anon эту таблицу не видит,
-- поэтому проверка всегда была ложной. Теперь проверку делает security definer функция,
-- которая отвечает только «это логотип активной организации — да/нет».

create or replace function public.is_public_organization_logo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (storage.foldername(object_name))[1] = 'organizations'
    and (storage.foldername(object_name))[3] = 'logos'
    and exists (
      select 1
      from public.organizations o
      where o.id::text = (storage.foldername(object_name))[2]
        and o.status = 'active'
    )
$$;

revoke all on function public.is_public_organization_logo(text) from public;
grant execute on function public.is_public_organization_logo(text) to anon, authenticated;

drop policy if exists "Organization login logos are publicly readable" on storage.objects;
create policy "Organization login logos are publicly readable"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'organization-assets'
  and public.is_public_organization_logo(name)
);
