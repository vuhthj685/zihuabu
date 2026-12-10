-- Pairing links reveal no Supabase credentials and can be consumed just once.
create table private.device_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

create function public.issue_device_link(p_user_id uuid, p_token_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.device_links (user_id, token_hash)
    values (p_user_id, p_token_hash)
  on conflict (user_id) do update
    set token_hash = excluded.token_hash, expires_at = excluded.expires_at;
$$;

create function public.consume_device_link(p_user_id uuid, p_token_hash text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with consumed as (
    delete from private.device_links
    where user_id = p_user_id and token_hash = p_token_hash and expires_at > now()
    returning 1
  )
  select exists (select 1 from consumed);
$$;

revoke all on function public.issue_device_link(uuid, text) from public, anon, authenticated;
revoke all on function public.consume_device_link(uuid, text) from public, anon, authenticated;
grant execute on function public.issue_device_link(uuid, text) to service_role;
grant execute on function public.consume_device_link(uuid, text) to service_role;

-- In a fresh personal deployment, only the bundled examples are public.
-- Leave the upstream sharing features available when self-hosting in its original mode.
alter table private.config add column personal_deployment boolean not null default false;

create function private.require_private_project()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility <> 'private' and (select personal_deployment from private.config limit 1) then
    raise exception 'Personal workspace projects must be private' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger personal_projects_are_private
before insert or update of visibility on public.projects
for each row execute function private.require_private_project();

create function public.enable_personal_deployment()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  lock table public.projects in share row exclusive mode;
  if exists (select 1 from public.projects where visibility <> 'private') then
    raise exception 'Make or migrate existing public projects explicitly before enabling personal mode';
  end if;
  update private.config set personal_deployment = true;
end;
$$;

revoke all on function public.enable_personal_deployment() from public, anon, authenticated;
grant execute on function public.enable_personal_deployment() to service_role;
