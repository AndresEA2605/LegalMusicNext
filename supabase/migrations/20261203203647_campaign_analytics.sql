create table public.campaign_reports (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  campaign_name text not null check (length(trim(campaign_name)) between 1 and 160),
  platform text not null check (length(trim(platform)) between 1 and 80),
  period_start date not null,
  period_end date not null,
  reach bigint not null default 0 check (reach >= 0),
  impressions bigint not null default 0 check (impressions >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  streams bigint not null default 0 check (streams >= 0),
  saves bigint not null default 0 check (saves >= 0),
  spend_minor bigint not null default 0 check (spend_minor >= 0),
  currency char(3) not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade,
  check (period_end >= period_start)
);

create index campaign_reports_studio_period_idx
  on public.campaign_reports (studio_id, period_end desc, id);
create index campaign_reports_work_period_idx
  on public.campaign_reports (studio_id, work_id, period_end desc, id);

alter table public.campaign_reports enable row level security;
revoke all on table public.campaign_reports from anon, authenticated;
grant select, insert, update, delete on table public.campaign_reports to authenticated;

create policy campaign_reports_member_read on public.campaign_reports
  for select to authenticated using (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer'])
    or exists (
      select 1
      from public.studio_memberships as membership
      join public.work_participants as participant
        on participant.studio_id = membership.studio_id
        and participant.person_id = membership.person_id
      where membership.studio_id = campaign_reports.studio_id
        and membership.user_id = (select auth.uid())
        and membership.role = 'collaborator'
        and membership.status = 'active'
        and participant.work_id = campaign_reports.work_id
    )
  );

create policy campaign_reports_manager_insert on public.campaign_reports
  for insert to authenticated with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and created_by = (select auth.uid())
  );

create policy campaign_reports_manager_update on public.campaign_reports
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (private.has_studio_role(studio_id, array['owner', 'admin', 'production']));

create policy campaign_reports_manager_delete on public.campaign_reports
  for delete to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']));

create or replace function public.get_personal_campaign_reports()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.user_profiles
    where user_id = current_user_id and account_type = 'collaborator'
  ) then
    raise exception 'Esta vista es para cuentas colaboradoras.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', rows.id,
      'studio_id', rows.studio_id,
      'studio_name', rows.studio_name,
      'work_id', rows.work_id,
      'work_title', rows.work_title,
      'campaign_name', rows.campaign_name,
      'platform', rows.platform,
      'period_start', rows.period_start,
      'period_end', rows.period_end,
      'reach', rows.reach,
      'impressions', rows.impressions,
      'clicks', rows.clicks,
      'streams', rows.streams,
      'saves', rows.saves,
      'spend_minor', rows.spend_minor,
      'currency', rows.currency
    ) order by rows.period_end desc, rows.created_at desc, rows.id)
    from (
      select report.id, report.studio_id, studio.name as studio_name,
        report.work_id, work.title as work_title, report.campaign_name,
        report.platform, report.period_start, report.period_end, report.reach,
        report.impressions, report.clicks, report.streams, report.saves,
        report.spend_minor, report.currency, report.created_at
      from public.campaign_reports as report
      join public.studios as studio on studio.id = report.studio_id
      join public.works as work on work.studio_id = report.studio_id and work.id = report.work_id
      where exists (
        select 1
        from public.studio_memberships as membership
        join public.work_participants as participant
          on participant.studio_id = membership.studio_id
          and participant.person_id = membership.person_id
        where membership.user_id = current_user_id
          and membership.studio_id = report.studio_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and participant.work_id = report.work_id
      )
      order by report.period_end desc, report.created_at desc, report.id
      limit 200
    ) as rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_personal_campaign_reports() from public, anon;
grant execute on function public.get_personal_campaign_reports() to authenticated;
