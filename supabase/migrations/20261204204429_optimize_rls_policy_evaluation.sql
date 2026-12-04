alter policy studio_invites_admin_read on public.studio_invites
  using (
    private.has_studio_role(studio_id, array['owner', 'admin'])
    or lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    or invitee_user_id = (select auth.uid())
  );
