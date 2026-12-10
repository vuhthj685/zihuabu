-- The device authorization page is a fixed route, not a workspace.
alter table public.orgs
  add constraint orgs_slug_not_device check (slug <> 'device') not valid;
