drop policy if exists studio_invites_admin_read on public.studio_invites;
create policy studio_invites_admin_read on public.studio_invites
  for select to authenticated
  using (
    private.has_studio_role(studio_id, array['owner', 'admin'])
    or lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    or invitee_user_id = (select auth.uid())
  );

drop policy if exists work_audio_share_links_manager_revoke on public.work_audio_share_links;
drop policy if exists work_audio_share_links_manager_download_update on public.work_audio_share_links;
create policy work_audio_share_links_manager_update on public.work_audio_share_links
  for update to authenticated
  using (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and revoked_at is null
  )
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
  );
