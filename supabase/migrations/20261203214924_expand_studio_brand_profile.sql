alter table public.studios
  add column brand_tagline text not null default '' check (length(brand_tagline) <= 120),
  add column brand_specialties text not null default '' check (length(brand_specialties) <= 240),
  add column brand_location text not null default '' check (length(brand_location) <= 120),
  add column brand_cover_path text;

grant update (
  brand_tagline,
  brand_specialties,
  brand_location,
  brand_cover_path
) on public.studios to authenticated;
