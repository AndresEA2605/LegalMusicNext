-- Índices justificados por patrones de consulta observados en cliente y RPCs:
-- 1. contracts-workflow.tsx (listado sin filtro de estado) y get_studio_dashboard (recent_contracts)
create index if not exists contracts_studio_updated_idx
  on public.contracts (studio_id, updated_at desc, id);

-- 2. get_studio_dashboard (monthly_payables filtra status <> 'cancelled', no cubierto por el índice parcial status = 'pending')
create index if not exists accounts_payable_studio_due_active_idx
  on public.accounts_payable (studio_id, due_date, id)
  where status <> 'cancelled';

-- 3. work-audio-panel.tsx (loadShareLinks ordena por created_at desc sin filtrar revoked_at is null)
create index if not exists work_audio_share_links_studio_work_created_idx
  on public.work_audio_share_links (studio_id, work_id, created_at desc);

analyze public.contracts;
analyze public.accounts_payable;
analyze public.work_audio_share_links;
