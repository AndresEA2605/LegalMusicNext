create or replace function private.seed_work_prelaunch_phase_five_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'delivery_four_weeks_ahead', 5, 1, 'Entregar a la distribuidora 4 semanas antes (mínimo técnico de 7 días para pitch editorial)', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'rejection_reserve_week', 5, 2, 'Reservar 1 semana extra para rechazos (la revisión puede tomar 2–5 días hábiles o más)', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'budget_vs_actual_active', 5, 3, 'Hoja de presupuesto frente a gasto real activa y al día', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'presave_landing_bio_link', 5, 4, 'Pre-save, landing page y enlace en bio preparados', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'teaser_calendar_organic_tests', 5, 5, 'Calendario de teasers y pruebas orgánicas de formatos y ganchos', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'press_contacts_embargo', 5, 6, 'Contactos de prensa, blogs, curadores y radio; envíos bajo embargo', false, false, false, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_five
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_five_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 5, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('delivery_four_weeks_ahead', 1, 'Entregar a la distribuidora 4 semanas antes (mínimo técnico de 7 días para pitch editorial)', true, false, false),
  ('rejection_reserve_week', 2, 'Reservar 1 semana extra para rechazos (la revisión puede tomar 2–5 días hábiles o más)', true, false, false),
  ('budget_vs_actual_active', 3, 'Hoja de presupuesto frente a gasto real activa y al día', true, true, false),
  ('presave_landing_bio_link', 4, 'Pre-save, landing page y enlace en bio preparados', false, false, false),
  ('teaser_calendar_organic_tests', 5, 'Calendario de teasers y pruebas orgánicas de formatos y ganchos', false, false, false),
  ('press_contacts_embargo', 6, 'Contactos de prensa, blogs, curadores y radio; envíos bajo embargo', false, false, false)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

revoke all on function private.seed_work_prelaunch_phase_five_tasks() from public, anon, authenticated;
