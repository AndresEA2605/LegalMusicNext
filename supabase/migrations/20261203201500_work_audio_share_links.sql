create table if not exists public.work_audio_share_links (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create index if not exists work_audio_share_links_active_lookup_idx
  on public.work_audio_share_links (token_hash)
  where revoked_at is null;

alter table public.work_audio_share_links enable row level security;
revoke all on table public.work_audio_share_links from anon, authenticated;
grant select on table public.work_audio_share_links to authenticated;
grant insert (studio_id, work_id, token_hash, created_by)
  on table public.work_audio_share_links to authenticated;
grant update (revoked_at) on table public.work_audio_share_links to authenticated;

drop policy if exists work_audio_share_links_manager_read on public.work_audio_share_links;
create policy work_audio_share_links_manager_read on public.work_audio_share_links
  for select to authenticated using (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
  );

drop policy if exists work_audio_share_links_manager_insert on public.work_audio_share_links;
create policy work_audio_share_links_manager_insert on public.work_audio_share_links
  for insert to authenticated with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and created_by = (select auth.uid())
  );

drop policy if exists work_audio_share_links_manager_revoke on public.work_audio_share_links;
create policy work_audio_share_links_manager_revoke on public.work_audio_share_links
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and revoked_at is not null
  );

drop trigger if exists work_audio_share_links_prevent_scope_change on public.work_audio_share_links;
create trigger work_audio_share_links_prevent_scope_change
  before update on public.work_audio_share_links
  for each row execute function private.prevent_scope_change();

drop trigger if exists work_audio_share_links_audit on public.work_audio_share_links;
create trigger work_audio_share_links_audit
  after insert or update on public.work_audio_share_links
  for each row execute function private.write_audit_event();
