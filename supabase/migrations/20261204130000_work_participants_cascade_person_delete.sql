-- Allow deleting a person even if they are credited as a work participant;
-- contracts and events keep ON DELETE RESTRICT to protect legal/financial history.
alter table public.work_participants
  drop constraint if exists work_participants_studio_id_person_id_fkey,
  add constraint work_participants_studio_id_person_id_fkey
    foreign key (studio_id, person_id)
    references public.people(studio_id, id)
    on delete cascade;
