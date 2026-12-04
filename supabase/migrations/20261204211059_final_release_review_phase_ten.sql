create table public.work_prelaunch_release_reviews (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved')),
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  notes text not null default '' check (length(notes) <= 3000),
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'approved' and approved_by is not null and approved_at is not null) or (status = 'pending' and approved_by is null and approved_at is null)),
  unique (studio_id, work_id),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create trigger work_prelaunch_release_reviews_set_updated_at
  before update on public.work_prelaunch_release_reviews
  for each row execute function private.set_updated_at();
alter table public.work_prelaunch_release_reviews enable row level security;
revoke all on table public.work_prelaunch_release_reviews from anon, authenticated;
grant select on table public.work_prelaunch_release_reviews to authenticated;
grant update (status, notes, updated_by) on table public.work_prelaunch_release_reviews to authenticated;
create policy work_prelaunch_release_reviews_scoped_read on public.work_prelaunch_release_reviews
  for select to authenticated using (private.can_access_work_prelaunch(studio_id, work_id));
create policy work_prelaunch_release_reviews_manager_update on public.work_prelaunch_release_reviews
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

create or replace function private.seed_work_prelaunch_release_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_release_reviews (studio_id, work_id, updated_by)
  values (new.studio_id, new.work_id, new.created_by)
  on conflict (studio_id, work_id) do nothing;
  return new;
end;
$$;
create trigger work_prelaunch_plans_seed_release_review
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_release_review();
insert into public.work_prelaunch_release_reviews (studio_id, work_id, updated_by)
select studio_id, work_id, created_by from public.work_prelaunch_plans
on conflict (studio_id, work_id) do nothing;

create or replace function private.enforce_work_prelaunch_release_readiness()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  missing_required integer;
  missing_assignments integer;
  missing_expense_support integer;
  missing_metadata integer;
  missing_release_date boolean;
begin
  if new.status <> 'approved' then
    new.approved_by := null;
    new.approved_at := null;
    return new;
  end if;

  if new.updated_by is distinct from (select auth.uid()) then
    raise exception 'La aprobación debe registrarse desde la cuenta activa.' using errcode = '42501';
  end if;

  select count(*) into missing_required
  from public.work_prelaunch_tasks as task
  where task.studio_id = new.studio_id and task.work_id = new.work_id
    and task.is_required and task.status <> 'complete';

  select count(*) into missing_assignments
  from public.work_prelaunch_tasks as task
  where task.studio_id = new.studio_id and task.work_id = new.work_id
    and (length(trim(task.responsible)) = 0 or task.due_date is null);

  select (
    (select count(*) from public.work_prelaunch_tasks as task
      where task.studio_id = new.studio_id and task.work_id = new.work_id
        and ((task.actual_cost > 0) or (task.is_required and task.is_file_spec))
        and length(trim(task.support_reference)) = 0)
    +
    (select count(*) from public.work_prelaunch_daily_metrics as metric
      where metric.studio_id = new.studio_id and metric.work_id = new.work_id
        and metric.spend > 0 and length(trim(metric.support_reference)) = 0)
  ) into missing_expense_support;

  select count(*) into missing_metadata
  from public.work_prelaunch_distribution_metadata as metadata
  where metadata.studio_id = new.studio_id and metadata.work_id = new.work_id
    and (
      length(trim(metadata.distributor)) = 0
      or length(trim(metadata.release_title)) = 0
      or length(trim(metadata.primary_artists)) = 0
      or length(trim(metadata.composers_legal_names)) = 0
      or length(trim(metadata.splits_percentages)) = 0
      or length(trim(metadata.producer_credits)) = 0
      or length(trim(metadata.mix_master_credits)) = 0
      or length(trim(metadata.genre)) = 0
      or length(trim(metadata.subgenre)) = 0
      or length(trim(metadata.lyrics_language)) = 0
      or length(trim(metadata.isrc)) = 0
      or length(trim(metadata.upc)) = 0
      or length(trim(metadata.label)) = 0
      or length(trim(metadata.phonogram_copyright)) = 0
      or length(trim(metadata.composition_copyright)) = 0
      or length(trim(metadata.territories)) = 0
    );

  select plan.release_date is null into missing_release_date
  from public.work_prelaunch_plans as plan
  where plan.studio_id = new.studio_id and plan.work_id = new.work_id;

  if missing_required > 0 or missing_assignments > 0 or missing_expense_support > 0 or missing_metadata > 0 or coalesce(missing_release_date, true) then
    raise exception 'No se puede aprobar todavía: % requisitos indispensables, % tareas sin responsable/fecha, % gastos o entregables sin soporte, % fichas técnicas incompletas y fecha de lanzamiento pendiente.',
      missing_required, missing_assignments, missing_expense_support, missing_metadata
      using errcode = '23514';
  end if;

  new.approved_by := (select auth.uid());
  new.approved_at := now();
  return new;
end;
$$;

create trigger work_prelaunch_release_reviews_readiness_check
  before insert or update on public.work_prelaunch_release_reviews
  for each row execute function private.enforce_work_prelaunch_release_readiness();

create or replace function private.invalidate_work_prelaunch_release_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  update public.work_prelaunch_release_reviews as review
  set status = 'pending', approved_by = null, approved_at = null,
      updated_by = coalesce((select auth.uid()), review.updated_by)
  where review.studio_id = new.studio_id and review.work_id = new.work_id
    and review.status = 'approved';
  return new;
end;
$$;

create trigger work_prelaunch_tasks_invalidate_release_review
  after update on public.work_prelaunch_tasks
  for each row execute function private.invalidate_work_prelaunch_release_review();
create trigger work_prelaunch_metadata_invalidate_release_review
  after update on public.work_prelaunch_distribution_metadata
  for each row execute function private.invalidate_work_prelaunch_release_review();
create trigger work_prelaunch_plan_invalidate_release_review
  after update on public.work_prelaunch_plans
  for each row execute function private.invalidate_work_prelaunch_release_review();
create trigger work_prelaunch_metrics_invalidate_release_review
  after insert or update on public.work_prelaunch_daily_metrics
  for each row execute function private.invalidate_work_prelaunch_release_review();

revoke all on function private.seed_work_prelaunch_release_review() from public, anon, authenticated;
revoke all on function private.enforce_work_prelaunch_release_readiness() from public, anon, authenticated;
revoke all on function private.invalidate_work_prelaunch_release_review() from public, anon, authenticated;
