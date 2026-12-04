create or replace function private.seed_work_prelaunch_phase_eight_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'revenue_split_agreement', 8, 1, 'Reparto de ingresos acordado entre autores, productores, artista y equipo', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'taxes_invoices_withholding', 8, 2, 'Impuestos, facturación, retenciones, IVA y cuentas de cobro revisados', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'royalty_payout_calendar', 8, 3, 'Calendario de cobros de regalías definido (streaming suele pagar con 2–3 meses de retraso)', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'results_vs_kpis_report', 8, 4, 'Resultados del lanzamiento comparados con los KPIs objetivo', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'final_budget_report', 8, 5, 'Presupuesto final frente al gasto real; costo por stream y oyente', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'paid_channel_roi', 8, 6, 'ROI calculado por canal de pauta', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'income_sources_map', 8, 7, 'Mapa de ingresos: streaming, sociedad de gestión, sync, shows, merch y YouTube', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'next_release_budget', 8, 8, 'Presupuesto base ajustado para el siguiente lanzamiento', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'sustaining_content', 8, 9, 'Contenido de sostenimiento: remixes, acústicos o detrás de cámaras', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'second_promo_wave', 8, 10, 'Segunda ola de playlists y pauta sobre lo que mejor funcionó', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'pending_royalties_review', 8, 11, 'Regalías y cobros pendientes revisados', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'release_lessons_learned', 8, 12, 'Lecciones aprendidas documentadas', false, false, false, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_eight
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_eight_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 8, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('revenue_split_agreement', 1, 'Reparto de ingresos acordado entre autores, productores, artista y equipo', true, true, false),
  ('taxes_invoices_withholding', 2, 'Impuestos, facturación, retenciones, IVA y cuentas de cobro revisados', true, true, false),
  ('royalty_payout_calendar', 3, 'Calendario de cobros de regalías definido (streaming suele pagar con 2–3 meses de retraso)', true, true, false),
  ('results_vs_kpis_report', 4, 'Resultados del lanzamiento comparados con los KPIs objetivo', false, false, false),
  ('final_budget_report', 5, 'Presupuesto final frente al gasto real; costo por stream y oyente', false, true, false),
  ('paid_channel_roi', 6, 'ROI calculado por canal de pauta', false, true, false),
  ('income_sources_map', 7, 'Mapa de ingresos: streaming, sociedad de gestión, sync, shows, merch y YouTube', false, true, false),
  ('next_release_budget', 8, 'Presupuesto base ajustado para el siguiente lanzamiento', false, true, false),
  ('sustaining_content', 9, 'Contenido de sostenimiento: remixes, acústicos o detrás de cámaras', false, false, false),
  ('second_promo_wave', 10, 'Segunda ola de playlists y pauta sobre lo que mejor funcionó', false, false, false),
  ('pending_royalties_review', 11, 'Regalías y cobros pendientes revisados', false, true, false),
  ('release_lessons_learned', 12, 'Lecciones aprendidas documentadas', false, false, false)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

alter table public.work_prelaunch_daily_metrics
  add column listeners bigint not null default 0 check (listeners >= 0),
  add column attributed_revenue numeric(14,2) not null default 0 check (attributed_revenue >= 0);
grant insert (listeners, attributed_revenue) on table public.work_prelaunch_daily_metrics to authenticated;
grant update (listeners, attributed_revenue) on table public.work_prelaunch_daily_metrics to authenticated;

create table public.work_prelaunch_postlaunch_reports (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  target_followers bigint check (target_followers is null or target_followers >= 0),
  target_streams bigint check (target_streams is null or target_streams >= 0),
  target_listeners bigint check (target_listeners is null or target_listeners >= 0),
  target_presaves bigint check (target_presaves is null or target_presaves >= 0),
  target_clicks bigint check (target_clicks is null or target_clicks >= 0),
  target_spend numeric(14,2) check (target_spend is null or target_spend >= 0),
  budget_currency char(3) not null default 'COP' check (budget_currency ~ '^[A-Z]{3}$'),
  revenue_split_agreement text not null default '' check (length(revenue_split_agreement) <= 3000),
  tax_invoice_notes text not null default '' check (length(tax_invoice_notes) <= 3000),
  payout_calendar text not null default '' check (length(payout_calendar) <= 3000),
  next_release_budget numeric(14,2) check (next_release_budget is null or next_release_budget >= 0),
  next_release_currency char(3) not null default 'COP' check (next_release_currency ~ '^[A-Z]{3}$'),
  lessons_learned text not null default '' check (length(lessons_learned) <= 5000),
  updated_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, work_id),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create trigger work_prelaunch_postlaunch_reports_set_updated_at
  before update on public.work_prelaunch_postlaunch_reports
  for each row execute function private.set_updated_at();
alter table public.work_prelaunch_postlaunch_reports enable row level security;
revoke all on table public.work_prelaunch_postlaunch_reports from anon, authenticated;
grant select on table public.work_prelaunch_postlaunch_reports to authenticated;
grant insert (studio_id, work_id, updated_by) on table public.work_prelaunch_postlaunch_reports to authenticated;
grant update (
  target_followers, target_streams, target_listeners, target_presaves, target_clicks,
  target_spend, budget_currency, revenue_split_agreement, tax_invoice_notes,
  payout_calendar, next_release_budget, next_release_currency, lessons_learned, updated_by
) on table public.work_prelaunch_postlaunch_reports to authenticated;
create policy work_prelaunch_postlaunch_reports_scoped_read on public.work_prelaunch_postlaunch_reports
  for select to authenticated using (private.can_access_work_prelaunch(studio_id, work_id));
create policy work_prelaunch_postlaunch_reports_manager_insert on public.work_prelaunch_postlaunch_reports
  for insert to authenticated with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );
create policy work_prelaunch_postlaunch_reports_manager_update on public.work_prelaunch_postlaunch_reports
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

create or replace function private.seed_work_prelaunch_postlaunch_report()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_postlaunch_reports (studio_id, work_id, updated_by)
  values (new.studio_id, new.work_id, new.created_by)
  on conflict (studio_id, work_id) do nothing;
  return new;
end;
$$;
create trigger work_prelaunch_plans_seed_postlaunch_report
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_postlaunch_report();
insert into public.work_prelaunch_postlaunch_reports (studio_id, work_id, updated_by)
select studio_id, work_id, created_by from public.work_prelaunch_plans
on conflict (studio_id, work_id) do nothing;

create table public.work_prelaunch_income_entries (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  source text not null check (source in ('streaming', 'collecting_society', 'sync', 'shows', 'merch', 'youtube', 'other')),
  period_start date,
  period_end date,
  received_at date,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  currency char(3) not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'expected' check (status in ('expected', 'pending', 'received')),
  notes text not null default '' check (length(notes) <= 1500),
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  updated_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_start is null or period_end is null or period_end >= period_start),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);
create index work_prelaunch_income_entries_period_idx
  on public.work_prelaunch_income_entries (studio_id, work_id, source, period_start desc);
create trigger work_prelaunch_income_entries_set_updated_at
  before update on public.work_prelaunch_income_entries
  for each row execute function private.set_updated_at();
alter table public.work_prelaunch_income_entries enable row level security;
revoke all on table public.work_prelaunch_income_entries from anon, authenticated;
grant select on table public.work_prelaunch_income_entries to authenticated;
grant insert (studio_id, work_id, source, period_start, period_end, received_at, amount, currency, status, notes, created_by, updated_by)
  on table public.work_prelaunch_income_entries to authenticated;
grant update (source, period_start, period_end, received_at, amount, currency, status, notes, updated_by)
  on table public.work_prelaunch_income_entries to authenticated;
create policy work_prelaunch_income_entries_scoped_read on public.work_prelaunch_income_entries
  for select to authenticated using (private.can_access_work_prelaunch(studio_id, work_id));
create policy work_prelaunch_income_entries_manager_insert on public.work_prelaunch_income_entries
  for insert to authenticated with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and created_by = (select auth.uid())
    and updated_by = (select auth.uid())
  );
create policy work_prelaunch_income_entries_manager_update on public.work_prelaunch_income_entries
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

revoke all on function private.seed_work_prelaunch_phase_eight_tasks() from public, anon, authenticated;
revoke all on function private.seed_work_prelaunch_postlaunch_report() from public, anon, authenticated;
