alter table public.work_prelaunch_tasks
  drop constraint work_prelaunch_tasks_phase_check,
  add constraint work_prelaunch_tasks_phase_check check (phase between 2 and 8),
  add column budget_estimate numeric(14,2) check (budget_estimate is null or budget_estimate >= 0),
  add column actual_cost numeric(14,2) check (actual_cost is null or actual_cost >= 0),
  add column budget_currency char(3) not null default 'COP' check (budget_currency ~ '^[A-Z]{3}$'),
  add column support_reference text not null default '' check (length(support_reference) <= 1000);

grant update (status, responsible, due_date, notes, budget_estimate, actual_cost, budget_currency, support_reference, updated_by)
  on table public.work_prelaunch_tasks to authenticated;

create table public.work_prelaunch_distribution_metadata (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  distributor text not null default '' check (length(distributor) <= 180),
  distribution_plan text not null default '' check (length(distribution_plan) <= 500),
  commission_details text not null default '' check (length(commission_details) <= 1500),
  release_title text not null default '' check (length(release_title) <= 240),
  release_version text not null default '' check (length(release_version) <= 120),
  primary_artists text not null default '' check (length(primary_artists) <= 1000),
  featured_artists text not null default '' check (length(featured_artists) <= 1000),
  composers_legal_names text not null default '' check (length(composers_legal_names) <= 3000),
  splits_percentages text not null default '' check (length(splits_percentages) <= 3000),
  producer_credits text not null default '' check (length(producer_credits) <= 2000),
  mix_master_credits text not null default '' check (length(mix_master_credits) <= 2000),
  musician_credits text not null default '' check (length(musician_credits) <= 3000),
  genre text not null default '' check (length(genre) <= 120),
  subgenre text not null default '' check (length(subgenre) <= 120),
  lyrics_language text not null default '' check (length(lyrics_language) <= 80),
  is_explicit boolean not null default false,
  isrc text not null default '' check (length(isrc) <= 20),
  upc text not null default '' check (length(upc) <= 20),
  label text not null default '' check (length(label) <= 180),
  phonogram_copyright text not null default '' check (length(phonogram_copyright) <= 300),
  composition_copyright text not null default '' check (length(composition_copyright) <= 300),
  territories text not null default '' check (length(territories) <= 1000),
  presave_date date,
  spotify_profile text not null default '' check (length(spotify_profile) <= 500),
  apple_profile text not null default '' check (length(apple_profile) <= 500),
  amazon_profile text not null default '' check (length(amazon_profile) <= 500),
  youtube_profile text not null default '' check (length(youtube_profile) <= 500),
  editorial_pitch text not null default '' check (length(editorial_pitch) <= 3000),
  lyrics_sync_notes text not null default '' check (length(lyrics_sync_notes) <= 1500),
  updated_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, work_id),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);

create trigger work_prelaunch_distribution_metadata_set_updated_at
  before update on public.work_prelaunch_distribution_metadata
  for each row execute function private.set_updated_at();
alter table public.work_prelaunch_distribution_metadata enable row level security;
revoke all on table public.work_prelaunch_distribution_metadata from anon, authenticated;
grant select on table public.work_prelaunch_distribution_metadata to authenticated;
grant insert (studio_id, work_id, updated_by) on table public.work_prelaunch_distribution_metadata to authenticated;
grant update (
  distributor, distribution_plan, commission_details, release_title, release_version,
  primary_artists, featured_artists, composers_legal_names, splits_percentages,
  producer_credits, mix_master_credits, musician_credits, genre, subgenre,
  lyrics_language, is_explicit, isrc, upc, label, phonogram_copyright,
  composition_copyright, territories, presave_date, spotify_profile, apple_profile,
  amazon_profile, youtube_profile, editorial_pitch, lyrics_sync_notes, updated_by
) on table public.work_prelaunch_distribution_metadata to authenticated;

create policy work_prelaunch_metadata_scoped_read on public.work_prelaunch_distribution_metadata
  for select to authenticated
  using (private.can_access_work_prelaunch(studio_id, work_id));
create policy work_prelaunch_metadata_manager_insert on public.work_prelaunch_distribution_metadata
  for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );
create policy work_prelaunch_metadata_manager_update on public.work_prelaunch_distribution_metadata
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'production']))
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production'])
    and updated_by = (select auth.uid())
  );

create or replace function private.seed_work_prelaunch_phase_two_tasks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_tasks
    (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
  values
    (new.studio_id, new.work_id, 'mix_master_approved', 2, 1, 'Mezcla y master aprobados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'splits_signed', 2, 2, 'Splits firmados: autoría, producción e intérpretes', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'samples_licenses_verified', 2, 3, 'Samples y licencias verificados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'master_agreement', 2, 4, 'Contrato de producción, cesión o licencia del master', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'master_wav_specs', 2, 5, 'Master WAV: estéreo, 16 o 24 bits y 44.1 kHz o superior', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'audio_quality_check', 2, 6, 'Verificar clipping, silencios y que el WAV provenga del master, no de MP3', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'content_id_clearance', 2, 7, 'Sin conflictos con Content ID de terceros', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'rights_registration', 2, 8, 'Registro de derechos de autor y conexos; ISRC e ISWC', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'artist_trademark', 2, 9, 'Registro de marca del artista, si aplica', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'investment_recoupment', 2, 10, 'Recuperación de inversión acordada por escrito', false, true, false, new.created_by),
    (new.studio_id, new.work_id, 'audio_variants', 2, 11, 'Versiones necesarias: original, clean/explicit, instrumental o acústica', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'spatial_audio', 2, 12, 'Dolby Atmos o audio espacial, si aplica', false, false, true, new.created_by),
    (new.studio_id, new.work_id, 'distributor_selected', 3, 1, 'Distribuidora elegida, cuenta activa y términos revisados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'distribution_account_paid', 3, 2, 'Plan de distribución pagado; comisiones, datos fiscales y cobro configurados', true, true, false, new.created_by),
    (new.studio_id, new.work_id, 'cover_file_spec', 3, 3, 'Portada JPG/PNG, 3000 × 3000 px, cuadrada y RGB', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cover_content_rules', 3, 4, 'Portada sin logos de plataformas, URLs, precios ni redes; solo artista y título', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'cover_metadata_match', 3, 5, 'Nombre del artista y título de portada idénticos a la metadata', true, false, true, new.created_by),
    (new.studio_id, new.work_id, 'distribution_factsheet', 3, 6, 'Ficha técnica única completada y revisada', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'release_title_version', 3, 7, 'Título y versión definidos (Remix, Live, Acoustic, etc.)', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'artist_credits_consistent', 3, 8, 'Artista principal y featuring iguales en todas las plataformas', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'legal_authors_splits', 3, 9, 'Autores con nombre legal completo y porcentajes acordados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'technical_credits', 3, 10, 'Créditos de producción, mezcla, master y músicos completos', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'genre_language_explicit', 3, 11, 'Género, subgénero, idioma y marcación explícita definidos', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'isrc_upc', 3, 12, 'ISRC de la canción y UPC del lanzamiento confirmados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'label_copyright_lines', 3, 13, 'Sello y líneas ℗ (master) y © (composición) definidos', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'territories_release_presave', 3, 14, 'Territorios, fecha de lanzamiento y preventa configurados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'artist_platform_profiles', 3, 15, 'Enlaces a perfiles existentes para evitar perfiles duplicados', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'distribution_splits_loaded', 3, 16, 'Splits cargados en la distribuidora, si esta los reparte', true, false, false, new.created_by),
    (new.studio_id, new.work_id, 'artist_profiles_updated', 3, 17, 'Perfiles verificados y actualizados (bio, foto y banner)', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'editorial_pitch', 3, 18, 'Pitch editorial preparado para Spotify, Apple, Amazon y YouTube Music', false, false, false, new.created_by),
    (new.studio_id, new.work_id, 'lyrics_synchronized', 3, 19, 'Letra sincronizada en Musixmatch, Apple y Spotify', false, false, false, new.created_by)
  on conflict (studio_id, work_id, task_key) do nothing;
  return new;
end;
$$;

insert into public.work_prelaunch_tasks
  (studio_id, work_id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, updated_by)
select plan.studio_id, plan.work_id, seed.task_key, 3, seed.sort_order, seed.title, seed.is_required, seed.is_financial, seed.is_file_spec, plan.created_by
from public.work_prelaunch_plans as plan
cross join (values
  ('distributor_selected', 1, 'Distribuidora elegida, cuenta activa y términos revisados', true, false, false),
  ('distribution_account_paid', 2, 'Plan de distribución pagado; comisiones, datos fiscales y cobro configurados', true, true, false),
  ('cover_file_spec', 3, 'Portada JPG/PNG, 3000 × 3000 px, cuadrada y RGB', true, false, true),
  ('cover_content_rules', 4, 'Portada sin logos de plataformas, URLs, precios ni redes; solo artista y título', true, false, true),
  ('cover_metadata_match', 5, 'Nombre del artista y título de portada idénticos a la metadata', true, false, true),
  ('distribution_factsheet', 6, 'Ficha técnica única completada y revisada', true, false, false),
  ('release_title_version', 7, 'Título y versión definidos (Remix, Live, Acoustic, etc.)', true, false, false),
  ('artist_credits_consistent', 8, 'Artista principal y featuring iguales en todas las plataformas', true, false, false),
  ('legal_authors_splits', 9, 'Autores con nombre legal completo y porcentajes acordados', true, false, false),
  ('technical_credits', 10, 'Créditos de producción, mezcla, master y músicos completos', true, false, false),
  ('genre_language_explicit', 11, 'Género, subgénero, idioma y marcación explícita definidos', true, false, false),
  ('isrc_upc', 12, 'ISRC de la canción y UPC del lanzamiento confirmados', true, false, false),
  ('label_copyright_lines', 13, 'Sello y líneas ℗ (master) y © (composición) definidos', true, false, false),
  ('territories_release_presave', 14, 'Territorios, fecha de lanzamiento y preventa configurados', true, false, false),
  ('artist_platform_profiles', 15, 'Enlaces a perfiles existentes para evitar perfiles duplicados', true, false, false),
  ('distribution_splits_loaded', 16, 'Splits cargados en la distribuidora, si esta los reparte', true, false, false),
  ('artist_profiles_updated', 17, 'Perfiles verificados y actualizados (bio, foto y banner)', false, false, false),
  ('editorial_pitch', 18, 'Pitch editorial preparado para Spotify, Apple, Amazon y YouTube Music', false, false, false),
  ('lyrics_synchronized', 19, 'Letra sincronizada en Musixmatch, Apple y Spotify', false, false, false)
) as seed(task_key, sort_order, title, is_required, is_financial, is_file_spec)
on conflict (studio_id, work_id, task_key) do nothing;

create or replace function private.seed_work_prelaunch_distribution_metadata()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.work_prelaunch_distribution_metadata (studio_id, work_id, updated_by)
  values (new.studio_id, new.work_id, new.created_by)
  on conflict (studio_id, work_id) do nothing;
  return new;
end;
$$;

create trigger work_prelaunch_plans_seed_distribution_metadata
  after insert on public.work_prelaunch_plans
  for each row execute function private.seed_work_prelaunch_distribution_metadata();

insert into public.work_prelaunch_distribution_metadata (studio_id, work_id, updated_by)
select studio_id, work_id, created_by from public.work_prelaunch_plans
on conflict (studio_id, work_id) do nothing;

revoke all on function private.seed_work_prelaunch_distribution_metadata() from public, anon, authenticated;
