create or replace function private.seed_work_prelaunch_phase_four_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'promo_content_minimum', 4, 1, 'Contenido mínimo de promoción: clips o teasers listos', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'artist_photo_short_bio', 4, 2, 'Foto de artista y biografía corta', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'music_video_assets', 4, 3, 'Video oficial, visualizer o lyric video, si aplica', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'content_bank', 4, 4, 'Banco de clips, detrás de cámaras y teasers', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'press_photos_epk', 4, 5, 'Fotos de prensa y EPK con bio, enlaces, contacto y música', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'visual_production_budget', 4, 6, 'Costos de video, fotos, edición y creadores documentados', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'spotify_canvas_spec', 4, 7, 'Canvas: video vertical 9:16, de 3 a 8 segundos y en loop', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'official_video_delivery_spec', 4, 8, 'Video oficial MP4 o MOV, 1080p o 4K; ISRC propio si aplica a Apple/YouTube Music', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'profile_banner_long_bio', 4, 9, 'Banner del perfil y biografía larga para el pitch editorial', false, false, true, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_phase_four
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_phase_four_tasks();

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 4, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('promo_content_minimum', 1, 'Contenido mínimo de promoción: clips o teasers listos', true, false, false),
  ('artist_photo_short_bio', 2, 'Foto de artista y biografía corta', true, false, true),
  ('music_video_assets', 3, 'Video oficial, visualizer o lyric video, si aplica', false, false, true),
  ('content_bank', 4, 'Banco de clips, detrás de cámaras y teasers', false, false, false),
  ('press_photos_epk', 5, 'Fotos de prensa y EPK con bio, enlaces, contacto y música', false, false, true),
  ('visual_production_budget', 6, 'Costos de video, fotos, edición y creadores documentados', false, true, false),
  ('spotify_canvas_spec', 7, 'Canvas: video vertical 9:16, de 3 a 8 segundos y en loop', false, false, true),
  ('official_video_delivery_spec', 8, 'Video oficial MP4 o MOV, 1080p o 4K; ISRC propio si aplica a Apple/YouTube Music', false, false, true),
  ('profile_banner_long_bio', 9, 'Banner del perfil y biografía larga para el pitch editorial', false, false, true)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

revoke all on function private.seed_work_prelaunch_phase_four_tasks() from public, anon, authenticated;
