create or replace function public.get_work_prelaunch_progress(target_studio_id uuid)
returns table (
  work_id uuid,
  has_plan boolean,
  total_tasks integer,
  completed_tasks integer,
  progress_percent integer,
  required_tasks integer,
  completed_required_tasks integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, auth
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not (
    private.has_studio_role(target_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer'])
    or exists (
      select 1
      from public.studio_memberships as membership
      where membership.studio_id = target_studio_id
        and membership.user_id = (select auth.uid())
        and membership.role = 'collaborator'
        and membership.status = 'active'
        and membership.person_id is not null
    )
  ) then
    raise exception 'Studio access denied' using errcode = '42501';
  end if;

  return query
  with accessible_works as (
    select work.id
    from public.works as work
    where work.studio_id = target_studio_id
      and (
        private.has_studio_role(target_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer'])
        or exists (
          select 1
          from public.studio_memberships as membership
          join public.work_participants as participant
            on participant.studio_id = membership.studio_id
            and participant.person_id = membership.person_id
          where membership.studio_id = target_studio_id
            and membership.user_id = (select auth.uid())
            and membership.role = 'collaborator'
            and membership.status = 'active'
            and participant.work_id = work.id
        )
      )
  )
  select
    accessible.id as work_id,
    (plan.id is not null) as has_plan,
    count(task.id)::integer as total_tasks,
    (count(task.id) filter (where task.status in ('complete', 'not_applicable')))::integer as completed_tasks,
    case when count(task.id) = 0 then 0
      else round(100.0 * (count(task.id) filter (where task.status in ('complete', 'not_applicable'))) / count(task.id))::integer
    end as progress_percent,
    (count(task.id) filter (where task.is_required))::integer as required_tasks,
    (count(task.id) filter (where task.is_required and task.status = 'complete'))::integer as completed_required_tasks
  from accessible_works as accessible
  left join public.work_prelaunch_plans as plan
    on plan.studio_id = target_studio_id and plan.work_id = accessible.id
  left join public.work_prelaunch_tasks as task
    on task.studio_id = target_studio_id and task.work_id = accessible.id
  group by accessible.id, plan.id;
end;
$$;

revoke all on function public.get_work_prelaunch_progress(uuid) from public, anon;
grant execute on function public.get_work_prelaunch_progress(uuid) to authenticated;
