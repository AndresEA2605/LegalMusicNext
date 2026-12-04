create or replace function private.seed_work_prelaunch_phase_six_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'paid_media_test_rules', 6, 1, 'Separar presupuesto de prueba y definir reglas para escalar o detener pauta', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'promotion_cost_kpis', 6, 2, 'Definir KPIs de costo por seguidor, stream, pre-save y clic', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'presave_launch_campaigns', 6, 3, 'Preparar campañas de pre-save y lanzamiento para TikTok e Instagram', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'creator_partnerships', 6, 4, 'Planear alianzas con creadores de contenido', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'playlist_strategy', 6, 5, 'Plan de playlists editoriales, independientes y colocación', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'pr_curator_agency_budget', 6, 6, 'Presupuesto de curadores, agencias y PR con soportes de gasto', false, true, false, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_six
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_six_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 6, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('paid_media_test_rules', 1, 'Separar presupuesto de prueba y definir reglas para escalar o detener pauta', true, true, false),
  ('promotion_cost_kpis', 2, 'Definir KPIs de costo por seguidor, stream, pre-save y clic', true, true, false),
  ('presave_launch_campaigns', 3, 'Preparar campañas de pre-save y lanzamiento para TikTok e Instagram', false, false, false),
  ('creator_partnerships', 4, 'Planear alianzas con creadores de contenido', false, false, false),
  ('playlist_strategy', 5, 'Plan de playlists editoriales, independientes y colocación', false, false, false),
  ('pr_curator_agency_budget', 6, 'Presupuesto de curadores, agencias y PR con soportes de gasto', false, true, false)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

revoke all on function private.seed_work_prelaunch_phase_six_tasks() from public, anon, authenticated;
