-- Почта платформы: журнал всех писем для владельца платформы.
--   outbound — письма, ушедшие через Resend (приглашения, восстановление пароля, ответы из Gmail
--              «от имени» info@/support@). Статусы приходят вебхуком Resend (resend-webhook).
--   inbound  — письма на info@ и support@: Cloudflare Email Worker пересылает копию в Gmail
--              и отдаёт письмо функции inbound-email.
-- Пишут только edge-функции (service role); читать может только владелец платформы.

create table if not exists public.platform_emails (
  id uuid primary key default gen_random_uuid(),
  direction text not null,
  kind text not null default 'other',
  status text not null default 'requested',
  provider_id text unique,
  message_id text,
  from_address text,
  from_name text,
  to_addresses text[] not null default '{}',
  cc_addresses text[] not null default '{}',
  reply_to text,
  subject text,
  text_body text,
  html_body text,
  attachments jsonb not null default '[]'::jsonb,
  events jsonb not null default '[]'::jsonb,
  requested_by uuid references auth.users (id) on delete set null,
  organization_id uuid references public.organizations (id) on delete set null,
  error text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_emails_direction_check check (direction in ('inbound', 'outbound')),
  constraint platform_emails_kind_check check (
    kind in ('invite', 'recovery', 'confirmation', 'email_change', 'magic_link', 'reauthentication', 'message', 'other')
  ),
  constraint platform_emails_status_check check (
    status in (
      'requested', 'received', 'sent', 'delivered', 'delivery_delayed',
      'opened', 'clicked', 'bounced', 'complained', 'failed'
    )
  )
);

create index if not exists platform_emails_created_at_idx on public.platform_emails (created_at desc);
create index if not exists platform_emails_direction_created_at_idx on public.platform_emails (direction, created_at desc);
create index if not exists platform_emails_unread_idx on public.platform_emails (created_at desc)
  where direction = 'inbound' and read_at is null;
create index if not exists platform_emails_requested_by_idx on public.platform_emails (requested_by);
create index if not exists platform_emails_organization_id_idx on public.platform_emails (organization_id);

alter table public.platform_emails enable row level security;

revoke all on public.platform_emails from anon, authenticated;
grant select on public.platform_emails to authenticated;

drop policy if exists "Platform owner reads platform emails" on public.platform_emails;
create policy "Platform owner reads platform emails"
  on public.platform_emails
  for select
  to authenticated
  using ((select public.is_platform_owner()));

-- Список для вкладки «Почта»: без тел писем, с именами людей и клубов.
create or replace function public.platform_list_emails(
  p_direction text default null,
  p_search text default null,
  p_limit integer default 50,
  p_before timestamptz default null
)
returns table (
  id uuid,
  direction text,
  kind text,
  status text,
  from_address text,
  from_name text,
  to_addresses text[],
  subject text,
  snippet text,
  has_attachments boolean,
  requested_by uuid,
  requested_by_name text,
  requested_by_email text,
  organization_id uuid,
  organization_name text,
  recipient_name text,
  error text,
  read_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can read platform mail.' using errcode = '42501';
  end if;

  return query
  select
    e.id,
    e.direction,
    e.kind,
    e.status,
    e.from_address,
    e.from_name,
    e.to_addresses,
    e.subject,
    left(regexp_replace(coalesce(e.text_body, ''), '\s+', ' ', 'g'), 160) as snippet,
    jsonb_array_length(e.attachments) > 0 as has_attachments,
    e.requested_by,
    requester.full_name as requested_by_name,
    requester.email as requested_by_email,
    e.organization_id,
    o.name as organization_name,
    recipient.full_name as recipient_name,
    e.error,
    e.read_at,
    e.created_at,
    e.updated_at
  from public.platform_emails e
  left join public.profiles requester on requester.id = e.requested_by
  left join public.organizations o on o.id = e.organization_id
  left join lateral (
    select p.full_name
    from public.profiles p
    where e.direction = 'outbound'
      and lower(p.email) = lower(e.to_addresses[1])
    limit 1
  ) recipient on true
  where (p_direction is null or e.direction = p_direction)
    and (p_before is null or e.created_at < p_before)
    and (
      v_search is null
      or e.subject ilike '%' || v_search || '%'
      or e.from_address ilike '%' || v_search || '%'
      or coalesce(e.from_name, '') ilike '%' || v_search || '%'
      or array_to_string(e.to_addresses, ' ') ilike '%' || v_search || '%'
      or coalesce(o.name, '') ilike '%' || v_search || '%'
    )
  order by e.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Счётчики для шапки вкладки.
create or replace function public.platform_email_counts()
returns table (inbound_unread bigint, inbound_total bigint, outbound_total bigint, outbound_problems bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can read platform mail.' using errcode = '42501';
  end if;

  return query
  select
    count(*) filter (where e.direction = 'inbound' and e.read_at is null),
    count(*) filter (where e.direction = 'inbound'),
    count(*) filter (where e.direction = 'outbound'),
    count(*) filter (where e.direction = 'outbound' and e.status in ('bounced', 'complained', 'failed'))
  from public.platform_emails e;
end;
$$;

create or replace function public.platform_mark_email_read(p_email_id uuid, p_read boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can manage platform mail.' using errcode = '42501';
  end if;

  update public.platform_emails
  set read_at = case when p_read then coalesce(read_at, now()) else null end,
      updated_at = now()
  where id = p_email_id;
end;
$$;

revoke all on function public.platform_list_emails(text, text, integer, timestamptz) from public, anon;
revoke all on function public.platform_email_counts() from public, anon;
revoke all on function public.platform_mark_email_read(uuid, boolean) from public, anon;
grant execute on function public.platform_list_emails(text, text, integer, timestamptz) to authenticated;
grant execute on function public.platform_email_counts() to authenticated;
grant execute on function public.platform_mark_email_read(uuid, boolean) to authenticated;
