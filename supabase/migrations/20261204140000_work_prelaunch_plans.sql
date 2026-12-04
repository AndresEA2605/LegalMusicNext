create table public.work_prelaunch_plans (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  status text not null default 'draft' check (status in ('draft', 'planning', 'launching', 'closed')),
  objective text not null default '' check (length(objective) <= 1200),
  release_date date,
  summary text not null default '' check (length(summary) <= 8000),
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  updated_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, work_id),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create trigger work_prelaunch_plans_set_updated_at
  before update on public.work_prelaunch_plans
  for each row execute function private.set_updated_at();

alter table public.work_prelaunch_plans enable row level security;
revoke all on table public.work_prelaunch_plans from anon, authenticated;
grant select on table public.work_prelaunch_plans to authenticated;
grant insert (studio_id, work_id, created_by, updated_by) on table public.work_prelaunch_plans to authenticated;
grant update (status, objective, release_date, summary, updated_by) on table public.work_prelaunch_plans to authenticated;

create policy work_prelaunch_plans_member_read on public.work_prelaunch_plans
  for select to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']));

create policy work_prelaunch_plans_manager_insert on public.work_prelaunch_plans
  for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and created_by = (select auth.uid())
    and updated_by = (select auth.uid())
  );

create policy work_prelaunch_plans_manager_update on public.work_prelaunch_plans
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );
