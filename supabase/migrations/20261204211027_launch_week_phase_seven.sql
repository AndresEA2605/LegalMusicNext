create or replace function private.seed_work_prelaunch_phase_seven_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'platforms_live_metadata_check', 7, 1, 'Verificar que la canción esté en todas las plataformas con metadata correcta', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'coordinated_channel_publication', 7, 2, 'Coordinar la publicación en los canales del artista y del equipo', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'daily_metrics_spend_review', 7, 3, 'Revisar métricas y gasto a diario y ajustar la pauta', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'community_live_activation', 7, 4, 'Activar lives, historias y respuesta a la comunidad', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'press_radio_activation', 7, 5, 'Activar prensa y radio', false, false, false, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_seven
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_seven_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 7, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('platforms_live_metadata_check', 1, 'Verificar que la canción esté en todas las plataformas con metadata correcta', true, false, false),
  ('coordinated_channel_publication', 2, 'Coordinar la publicación en los canales del artista y del equipo', true, false, false),
  ('daily_metrics_spend_review', 3, 'Revisar métricas y gasto a diario y ajustar la pauta', true, true, false),
  ('community_live_activation', 4, 'Activar lives, historias y respuesta a la comunidad', false, false, false),
  ('press_radio_activation', 5, 'Activar prensa y radio', false, false, false)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

create table public.work_prelaunch_daily_metrics (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  metric_date date not null,
  channel text not null check (length(trim(channel)) between 1 and 120),
  spend numeric(14,2) not null default 0 check (spend >= 0),
  currency char(3) not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  followers bigint not null default 0 check (followers >= 0),
  streams bigint not null default 0 check (streams >= 0),
  presaves bigint not null default 0 check (presaves >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  notes text not null default '' check (length(notes) <= 1500),
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  updated_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, work_id, metric_date, channel),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create index work_prelaunch_daily_metrics_date_idx
  on public.work_prelaunch_daily_metrics (studio_id, work_id, metric_date desc, channel);
create trigger work_prelaunch_daily_metrics_set_updated_at
  before update on public.work_prelaunch_daily_metrics
  for each row execute function private.set_updated_at();

alter table public.work_prelaunch_daily_metrics enable row level security;
revoke all on table public.work_prelaunch_daily_metrics from anon, authenticated;
grant select on table public.work_prelaunch_daily_metrics to authenticated;
grant insert (studio_id, work_id, metric_date, channel, spend, currency, followers, streams, presaves, clicks, notes, created_by, updated_by)
  on table public.work_prelaunch_daily_metrics to authenticated;
grant update (metric_date, channel, spend, currency, followers, streams, presaves, clicks, notes, updated_by)
  on table public.work_prelaunch_daily_metrics to authenticated;

create policy work_prelaunch_daily_metrics_scoped_read on public.work_prelaunch_daily_metrics
  for select to authenticated
  using (private.can_access_work_prelaunch(studio_id, work_id));
create policy work_prelaunch_daily_metrics_manager_insert on public.work_prelaunch_daily_metrics
  for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and created_by = (select auth.uid())
    and updated_by = (select auth.uid())
  );
create policy work_prelaunch_daily_metrics_manager_update on public.work_prelaunch_daily_metrics
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

revoke all on function private.seed_work_prelaunch_phase_seven_tasks() from public, anon, authenticated;
