-- Per-account choice of the "session time is over" alarm sound in the employee workspace.

alter table public.profiles
  add column if not exists session_alarm_sound text not null default 'classic';

alter table public.profiles
  drop constraint if exists profiles_session_alarm_sound_check;

alter table public.profiles
  add constraint profiles_session_alarm_sound_check
  check (session_alarm_sound in ('classic', 'siren', 'rapid', 'clock', 'emergency'));

-- Users cannot update this column directly; they change only their own value through this RPC.
create or replace function public.set_session_alarm_sound(target_sound text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;
  if target_sound not in ('classic', 'siren', 'rapid', 'clock', 'emergency') then
    raise exception 'Unknown alarm sound.';
  end if;

  update public.profiles
  set session_alarm_sound = target_sound
  where id = auth.uid();

  return target_sound;
end;
$$;

revoke all on function public.set_session_alarm_sound(text) from public, anon;
grant execute on function public.set_session_alarm_sound(text) to authenticated;
