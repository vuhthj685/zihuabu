-- Hosted Supabase requires a WHERE clause for writes through its API.
create or replace function public.enable_personal_deployment()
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
  update private.config set personal_deployment = true where singleton;
end;
$$;
