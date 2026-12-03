drop index if exists public.studio_memberships_collaborator_person_idx;
create unique index studio_memberships_collaborator_person_idx
  on public.studio_memberships (studio_id, person_id)
  where role = 'collaborator' and status = 'active' and person_id is not null;
