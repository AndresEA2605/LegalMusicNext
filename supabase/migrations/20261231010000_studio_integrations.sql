create table if not exists public.studio_integrations (
  studio_id uuid not null references public.studios(id) on delete cascade,
  provider text not null check (provider in ('mercadopago','resend')),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (studio_id, provider)
);

alter table public.studio_integrations enable row level security;

create policy "studio_integrations_select_own" on public.studio_integrations
  for select using (
    exists (
      select 1 from public.studio_memberships m
      where m.studio_id = studio_integrations.studio_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('owner','admin')
    )
  );

create policy "studio_integrations_write_own" on public.studio_integrations
  for all using (
    exists (
      select 1 from public.studio_memberships m
      where m.studio_id = studio_integrations.studio_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('owner','admin')
    )
  ) with check (
    exists (
      select 1 from public.studio_memberships m
      where m.studio_id = studio_integrations.studio_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('owner','admin')
    )
  );

drop trigger if exists trg_studio_integrations_updated_at on public.studio_integrations;
create trigger trg_studio_integrations_updated_at before update on public.studio_integrations
for each row execute function private.set_updated_at();
