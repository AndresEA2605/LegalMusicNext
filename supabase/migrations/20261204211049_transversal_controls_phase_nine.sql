alter table public.work_prelaunch_tasks
  drop constraint work_prelaunch_tasks_phase_check,
  add constraint work_prelaunch_tasks_phase_check check (phase between 2 and 9);

alter table public.work_prelaunch_daily_metrics
  add column support_reference text not null default '' check (length(support_reference) <= 1000);
grant insert (support_reference) on table public.work_prelaunch_daily_metrics to authenticated;
grant update (support_reference) on table public.work_prelaunch_daily_metrics to authenticated;

create or replace function private.seed_work_prelaunch_phase_nine_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'cross_responsibles_dates', 9, 1, 'Asignar responsable y fecha objetivo a cada tarea', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'cross_expense_supports', 9, 2, 'Adjuntar soporte a cada gasto: factura, cuenta de cobro o contrato', true, true, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_file_backup', 9, 3, 'Respaldar masters, artes y documentos del lanzamiento', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_approval_flow', 9, 4, 'Definir quién revisa y aprueba entregas, gastos y publicaciones', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'cross_plan_b', 9, 5, 'Documentar plan B para retrasos, rechazos, costos hundidos y anticipos', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'cross_template_split_sheet', 9, 6, 'Formato interno de split sheet disponible y respaldado', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_template_factsheet', 9, 7, 'Ficha técnica única revisada y lista para compartir', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_template_master_agreement', 9, 8, 'Formato de contrato de producción o licencia de master disponible', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_template_content_calendar', 9, 9, 'Calendario de contenido organizado y respaldado', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_template_editorial_pitch', 9, 10, 'Formato de pitch editorial completo y respaldado', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cross_template_results_report', 9, 11, 'Reporte de resultados del lanzamiento completado y respaldado', false, false, true, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_nine
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_nine_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 9, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('cross_responsibles_dates', 1, 'Asignar responsable y fecha objetivo a cada tarea', true, false, false),
  ('cross_expense_supports', 2, 'Adjuntar soporte a cada gasto: factura, cuenta de cobro o contrato', true, true, true),
  ('cross_file_backup', 3, 'Respaldar masters, artes y documentos del lanzamiento', true, false, true),
  ('cross_approval_flow', 4, 'Definir quién revisa y aprueba entregas, gastos y publicaciones', false, false, false),
  ('cross_plan_b', 5, 'Documentar plan B para retrasos, rechazos, costos hundidos y anticipos', false, true, false),
  ('cross_template_split_sheet', 6, 'Formato interno de split sheet disponible y respaldado', false, false, true),
  ('cross_template_factsheet', 7, 'Ficha técnica única revisada y lista para compartir', false, false, true),
  ('cross_template_master_agreement', 8, 'Formato de contrato de producción o licencia de master disponible', false, false, true),
  ('cross_template_content_calendar', 9, 'Calendario de contenido organizado y respaldado', false, false, true),
  ('cross_template_editorial_pitch', 10, 'Formato de pitch editorial completo y respaldado', false, false, true),
  ('cross_template_results_report', 11, 'Reporte de resultados del lanzamiento completado y respaldado', false, false, true)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

revoke all on function private.seed_work_prelaunch_phase_nine_tasks() from public, anon, authenticated;
