create or replace function private.can_access_work_prelaunch(target_studio_id uuid, target_work_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1
    from public.studio_memberships as membership
    where membership.studio_id = target_studio_id
      and membership.user_id = (select auth.uid())
      and membership.status = 'active'
      and membership.role in ('owner', 'admin', 'production', 'finance', 'technical', 'viewer')
  ) or exists (
    select 1
    from public.studio_memberships as membership
    join public.work_participants as participant
      on participant.studio_id = membership.studio_id
      and participant.person_id = membership.person_id
    where membership.studio_id = target_studio_id
      and membership.user_id = (select auth.uid())
      and membership.role = 'collaborator'
      and membership.status = 'active'
      and participant.work_id = target_work_id
  );
$$;
revoke all on function private.can_access_work_prelaunch(uuid, uuid) from public, anon;
grant execute on function private.can_access_work_prelaunch(uuid, uuid) to authenticated;

drop policy work_prelaunch_plans_member_read on public.work_prelaunch_plans;
create policy work_prelaunch_plans_scoped_read on public.work_prelaunch_plans
  for select to authenticated
  using (private.can_access_work_prelaunch(studio_id, work_id));

drop policy work_prelaunch_plans_manager_insert on public.work_prelaunch_plans;
create policy work_prelaunch_plans_manager_insert on public.work_prelaunch_plans
  for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and created_by = (select auth.uid())
    and updated_by = (select auth.uid())
  );

drop policy work_prelaunch_plans_manager_update on public.work_prelaunch_plans;
create policy work_prelaunch_plans_manager_update on public.work_prelaunch_plans
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

create table public.work_prelaunch_tasks (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  task_key text not null check (length(task_key) between 1 and 80),
  phase smallint not null default 2 check (phase = 2),
  sort_order smallint not null check (sort_order between 1 and 99),
  title text not null check (length(trim(title)) between 1 and 240),
  is_required boolean not null default false,
  is_financial boolean not null default false,
  is_file_spec boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'complete', 'blocked', 'not_applicable')),
  responsible text not null default '' check (length(responsible) <= 180),
  due_date date,
  notes text not null default '' check (length(notes) <= 3000),
  updated_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, work_id, task_key),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create index work_prelaunch_tasks_work_order_idx
  on public.work_prelaunch_tasks (studio_id, work_id, phase, sort_order);
create trigger work_prelaunch_tasks_set_updated_at
  before update on public.work_prelaunch_tasks
  for each row execute function private.set_updated_at();

alter table public.work_prelaunch_tasks enable row level security;
revoke all on table public.work_prelaunch_tasks from anon, authenticated;
grant select on table public.work_prelaunch_tasks to authenticated;
grant insert (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, responsible, due_date, notes, updated_by)
  on table public.work_prelaunch_tasks to authenticated;
grant update (status, responsible, due_date, notes, updated_by)
  on table public.work_prelaunch_tasks to authenticated;

create policy work_prelaunch_tasks_scoped_read on public.work_prelaunch_tasks
  for select to authenticated
  using (private.can_access_work_prelaunch(studio_id, work_id));
create policy work_prelaunch_tasks_manager_insert on public.work_prelaunch_tasks
  for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );
create policy work_prelaunch_tasks_manager_update on public.work_prelaunch_tasks
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

create or replace function private.seed_work_prelaunch_phase_two_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'mix_master_approved', 2, 1, 'Mezcla y master aprobados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'splits_signed', 2, 2, 'Splits firmados: autoría, producción e intérpretes', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'samples_licenses_verified', 2, 3, 'Samples y licencias verificados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'master_agreement', 2, 4, 'Contrato de producción, cesión o licencia del master', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'master_wav_specs', 2, 5, 'Master WAV: estéreo, 16 o 24 bits y 44.1 kHz o superior', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'audio_quality_check', 2, 6, 'Verificar clipping, silencios y que el WAV provenga del master, no de MP3', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'content_id_clearance', 2, 7, 'Sin conflictos con Content ID de terceros', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'rights_registration', 2, 8, 'Registro de derechos de autor y conexos; ISRC e ISWC', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'artist_trademark', 2, 9, 'Registro de marca del artista, si aplica', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'investment_recoupment', 2, 10, 'Recuperación de inversión acordada por escrito', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'audio_variants', 2, 11, 'Versiones necesarias: original, clean/explicit, instrumental o acústica', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'spatial_audio', 2, 12, 'Dolby Atmos o audio espacial, si aplica', false, false, true, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_two
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_two_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 2, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('mix_master_approved', 1, 'Mezcla y master aprobados', true, false, false),
  ('splits_signed', 2, 'Splits firmados: autoría, producción e intérpretes', true, false, false),
  ('samples_licenses_verified', 3, 'Samples y licencias verificados', true, false, false),
  ('master_agreement', 4, 'Contrato de producción, cesión o licencia del master', true, true, false),
  ('master_wav_specs', 5, 'Master WAV: estéreo, 16 o 24 bits y 44.1 kHz o superior', true, false, true),
  ('audio_quality_check', 6, 'Verificar clipping, silencios y que el WAV provenga del master, no de MP3', true, false, true),
  ('content_id_clearance', 7, 'Sin conflictos con Content ID de terceros', true, false, false),
  ('rights_registration', 8, 'Registro de derechos de autor y conexos; ISRC e ISWC', false, false, false),
  ('artist_trademark', 9, 'Registro de marca del artista, si aplica', false, false, false),
  ('investment_recoupment', 10, 'Recuperación de inversión acordada por escrito', false, true, false),
  ('audio_variants', 11, 'Versiones necesarias: original, clean/explicit, instrumental o acústica', false, false, true),
  ('spatial_audio', 12, 'Dolby Atmos o audio espacial, si aplica', false, false, true)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

revoke all on function private.seed_work_prelaunch_phase_two_tasks() from public, anon, authenticated;
