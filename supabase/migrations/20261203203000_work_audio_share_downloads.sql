alter table public.work_audio_share_links
  add column if not exists allow_downloads boolean not null default false;

grant update (revoked_at, allow_downloads)
  on table public.work_audio_share_links to authenticated;

drop policy if exists work_audio_share_links_manager_revoke on public.work_audio_share_links;
create policy work_audio_share_links_manager_revoke on public.work_audio_share_links
  for update to authenticated
  using (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and revoked_at is null
  )
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and revoked_at is not null
  );

drop policy if exists work_audio_share_links_manager_download_update on public.work_audio_share_links;
create policy work_audio_share_links_manager_download_update on public.work_audio_share_links
  for update to authenticated
  using (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and revoked_at is null
  )
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and revoked_at is null
  );
