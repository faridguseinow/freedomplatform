-- Онлайн-меню клуба для гостей (QR-код): https://<slug>menu.freedomplatform.cc.
--
-- Гость без входа видит только безопасные поля: название, цену, фото, состав комбо и «есть / нет».
-- Остатки, себестоимость и описания из каталога (в них бывают заметки о закупке) наружу не выходят:
-- для гостей есть отдельное описание, которое администратор пишет в разделе «Онлайн-меню».
--
-- organization_public_menus — подключено ли меню клубу (решает владелец платформы) и показывает ли
-- его клуб гостям (решает администратор). public_menu_items — правки администратора поверх каталога.
-- Нет строки = правило по умолчанию: товары и услуги без категории скрыты, остальное видно.

create table if not exists public.organization_public_menus (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  is_enabled boolean not null default false,
  is_published boolean not null default true,
  tagline text check (tagline is null or char_length(tagline) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.public_menu_items (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  item_kind text not null check (item_kind in ('category', 'product', 'service', 'combo')),
  item_id uuid not null,
  -- null = правило по умолчанию
  is_visible boolean,
  is_featured boolean not null default false,
  title text check (title is null or char_length(btrim(title)) between 1 and 120),
  description text check (description is null or char_length(description) <= 400),
  updated_at timestamptz not null default now(),
  primary key (organization_id, item_kind, item_id)
);

alter table public.organization_public_menus enable row level security;
alter table public.public_menu_items enable row level security;

revoke all on public.organization_public_menus, public.public_menu_items from anon, authenticated;
grant select on public.organization_public_menus to authenticated;
grant select, insert, update, delete on public.public_menu_items to authenticated;

drop policy if exists "Public menu settings are readable by org admins" on public.organization_public_menus;
create policy "Public menu settings are readable by org admins" on public.organization_public_menus
  for select to authenticated using (public.is_organization_admin(organization_id));

drop policy if exists "Public menu items are managed by org admins" on public.public_menu_items;
create policy "Public menu items are managed by org admins" on public.public_menu_items
  for all to authenticated
  using (public.is_organization_admin(organization_id))
  with check (public.is_organization_admin(organization_id));

-- Подключить или отключить меню клубу: только владелец платформы.
create or replace function public.set_public_menu_enabled(target_organization_id uuid, target_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_owner() then
    raise exception 'Only platform owners can connect the online menu.';
  end if;

  insert into public.organization_public_menus (organization_id, is_enabled)
  values (target_organization_id, target_enabled)
  on conflict (organization_id) do update set is_enabled = excluded.is_enabled, updated_at = now();
end;
$$;

-- Показать или скрыть меню и поменять подпись под названием: администратор клуба.
create or replace function public.update_public_menu_settings(
  target_organization_id uuid,
  target_published boolean,
  target_tagline text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_organization_admin(target_organization_id) then
    raise exception 'Only organization admins can change the online menu.';
  end if;

  update public.organization_public_menus
  set is_published = target_published,
      tagline = nullif(btrim(target_tagline), ''),
      updated_at = now()
  where organization_id = target_organization_id and is_enabled;

  if not found then
    raise exception 'The online menu is not connected for this organization.';
  end if;
end;
$$;

-- Все позиции, которые сейчас видит гость. Внутренняя функция: снаружи недоступна.
create or replace function public.public_menu_visible_items(target_organization_id uuid)
returns table (
  kind text,
  id uuid,
  category_id uuid,
  name text,
  description text,
  price numeric,
  is_hourly boolean,
  image_path text,
  in_stock boolean,
  is_featured boolean,
  sort_order integer
)
language sql
stable
security definer
set search_path = public
as $$
  with items as (
    select 'product'::text as kind, p.id, p.category_id, p.name, p.sale_price as price, false as is_hourly,
      p.image_path, (not p.track_stock or p.stock_quantity > 0) as in_stock, p.sort_order
    from public.products p
    where p.organization_id = target_organization_id and p.status = 'active'
    union all
    select 'service', s.id, s.category_id, s.name,
      case when s.pricing_type = 'hourly' then s.hourly_rate else s.fixed_price end,
      s.pricing_type = 'hourly', s.image_path, true, s.sort_order
    from public.services s
    where s.organization_id = target_organization_id and s.status = 'active'
    union all
    select 'combo', c.id, null::uuid, c.name, c.sale_price, false, c.image_path,
      -- одинаковый товар может стоять в составе дважды, поэтому количество суммируется
      not exists (
        select 1
        from public.combo_components cc
        join public.products p on p.id = cc.product_id
        where cc.combo_id = c.id and cc.is_required and p.track_stock
        group by p.id, p.status, p.stock_quantity
        having p.status <> 'active' or p.stock_quantity < sum(cc.quantity)
      ),
      c.sort_order
    from public.combos c
    where c.organization_id = target_organization_id and c.status = 'active'
  )
  select i.kind, i.id, cat.id, coalesce(btrim(o.title), i.name), nullif(btrim(o.description), ''), i.price,
    i.is_hourly, i.image_path, i.in_stock, coalesce(o.is_featured, false), i.sort_order
  from items i
  left join public.public_menu_items o
    on o.organization_id = target_organization_id and o.item_kind = i.kind and o.item_id = i.id
  left join public.catalog_categories cat
    on cat.id = i.category_id and cat.organization_id = target_organization_id and cat.status = 'active'
  left join public.public_menu_items oc
    on oc.organization_id = target_organization_id and oc.item_kind = 'category' and oc.item_id = cat.id
  where coalesce(o.is_visible, i.kind = 'combo' or cat.id is not null)
    and coalesce(oc.is_visible, true);
$$;

-- Меню для гостя. null — меню не подключено, скрыто или клуб не активен.
create or replace function public.get_public_menu(target_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'organization', jsonb_build_object(
      'name', o.name,
      'slug', o.slug,
      'logo_path', o.logo_path,
      'currency_code', o.currency_code,
      'tagline', m.tagline
    ),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(btrim(oc.title), c.name))
        order by c.sort_order, c.name)
      from public.catalog_categories c
      left join public.public_menu_items oc
        on oc.organization_id = o.id and oc.item_kind = 'category' and oc.item_id = c.id
      where c.organization_id = o.id
        and c.status = 'active'
        and c.id in (select v.category_id from public.public_menu_visible_items(o.id) v)
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'kind', v.kind,
        'category_id', v.category_id,
        'name', v.name,
        'description', v.description,
        'price', v.price,
        'is_hourly', v.is_hourly,
        'image_path', v.image_path,
        'in_stock', v.in_stock,
        'is_featured', v.is_featured,
        'components', case when v.kind = 'combo' then coalesce((
          select jsonb_agg(jsonb_build_object('name', x.name, 'quantity', x.quantity, 'minutes', x.minutes)
            order by x.position)
          from (
            select coalesce(btrim(ov.title), p.name, s.name) as name, sum(cc.quantity) as quantity,
              cc.included_minutes as minutes, min(cc.sort_order) as position
            from public.combo_components cc
            left join public.products p on p.id = cc.product_id
            left join public.services s on s.id = cc.service_id
            left join public.public_menu_items ov
              on ov.organization_id = o.id
              and ov.item_kind = cc.component_type::text
              and ov.item_id = coalesce(cc.product_id, cc.service_id)
            where cc.combo_id = v.id
            group by coalesce(cc.product_id, cc.service_id), ov.title, p.name, s.name, cc.included_minutes
          ) x
        ), '[]'::jsonb) end
      ) order by v.in_stock desc, v.is_featured desc, v.sort_order, v.name)
      from public.public_menu_visible_items(o.id) v
    ), '[]'::jsonb)
  )
  from public.organizations o
  join public.organization_public_menus m on m.organization_id = o.id
  where o.slug = lower(btrim(target_slug))
    and o.status = 'active'
    and m.is_enabled
    and m.is_published;
$$;

-- Фото открыты гостям только у позиций, которые есть в опубликованном меню.
create or replace function public.is_public_menu_image(object_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organizations o
    join public.organization_public_menus m on m.organization_id = o.id and m.is_enabled and m.is_published
    cross join lateral public.public_menu_visible_items(o.id) v
    where split_part(object_name, '/', 1) = 'organizations'
      and o.id::text = split_part(object_name, '/', 2)
      and o.status = 'active'
      and v.image_path = object_name
  );
$$;

revoke all on function public.set_public_menu_enabled(uuid, boolean) from public, anon;
revoke all on function public.update_public_menu_settings(uuid, boolean, text) from public, anon;
revoke all on function public.public_menu_visible_items(uuid) from public, anon, authenticated;
revoke all on function public.get_public_menu(text) from public;
revoke all on function public.is_public_menu_image(text) from public;
grant execute on function public.set_public_menu_enabled(uuid, boolean) to authenticated;
grant execute on function public.update_public_menu_settings(uuid, boolean, text) to authenticated;
grant execute on function public.get_public_menu(text) to anon, authenticated;
grant execute on function public.is_public_menu_image(text) to anon, authenticated;

drop policy if exists "Public menu images are publicly readable" on storage.objects;
create policy "Public menu images are publicly readable"
on storage.objects
for select
to anon
using (bucket_id = 'organization-assets' and public.is_public_menu_image(name));

-- Адреса <slug>menu заняты онлайн-меню: новый клуб с таким адресом не должен их перехватить.
alter table public.organizations drop constraint if exists organizations_slug_menu_check;
alter table public.organizations
  add constraint organizations_slug_menu_check check (slug !~ 'menu$');

-- Первый клуб с онлайн-меню.
insert into public.organization_public_menus (organization_id, is_enabled)
select id, true from public.organizations where slug = 'theliga'
on conflict (organization_id) do nothing;
