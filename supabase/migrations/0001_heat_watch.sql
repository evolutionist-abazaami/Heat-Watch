-- Heat Watch published releases. One release = one complete run of the processing pipeline.
create extension if not exists postgis;

create table public.releases (
  id bigint generated always as identity primary key,
  folder text not null unique,               -- folder in the heat-watch storage bucket
  kind text not null check (kind in ('observed', 'demonstration')),
  processed date not null,
  is_current boolean not null default false,
  metadata jsonb not null,                   -- catalog fields that are not normalised below
  boundary geometry(Geometry, 4326) not null,
  created_at timestamptz not null default now()
);
create unique index releases_one_current on public.releases (is_current) where is_current;

create table public.periods (
  release_id bigint not null references public.releases on delete cascade,
  id text not null,
  year int not null,
  season text not null check (season in ('dry', 'wet')),
  status text not null check (status in ('ok', 'limited', 'unavailable')),
  coverage real not null check (coverage between 0 and 1),
  document jsonb not null,
  primary key (release_id, id),
  -- An unavailable period must never carry statistics.
  check (status <> 'unavailable' or document -> 'stats' = 'null'::jsonb)
);

create table public.land_cover (
  release_id bigint not null references public.releases on delete cascade,
  year int not null,
  document jsonb not null,
  primary key (release_id, year)
);

create table public.hotspots (
  release_id bigint not null references public.releases on delete cascade,
  id text not null,
  position int not null,
  season text not null check (season in ('dry', 'wet')),
  properties jsonb not null,
  geom geometry(Geometry, 4326) not null,
  primary key (release_id, id)
);
create index hotspots_geom on public.hotspots using gist (geom);

create table public.places (
  release_id bigint not null references public.releases on delete cascade,
  name text not null,
  kind text not null,
  geom geometry(Point, 4326) not null,
  primary key (release_id, name)
);
create index places_geom on public.places using gist (geom);

alter table public.releases enable row level security;
alter table public.periods enable row level security;
alter table public.land_cover enable row level security;
alter table public.hotspots enable row level security;
alter table public.places enable row level security;

create policy "public read" on public.releases for select using (true);
create policy "public read" on public.periods for select using (true);
create policy "public read" on public.land_cover for select using (true);
create policy "public read" on public.hotspots for select using (true);
create policy "public read" on public.places for select using (true);
grant select on public.releases, public.periods, public.land_cover, public.hotspots, public.places to anon, authenticated;
-- No insert, update or delete policy exists: only the service role can write.

-- Stores a complete release in one transaction and makes it current.
create function public.publish_release(folder text, catalog jsonb, boundary jsonb, hotspots jsonb, places jsonb)
returns bigint language plpgsql set search_path = public, extensions as $$
declare rid bigint;
begin
  update releases set is_current = false where is_current;
  insert into releases (folder, kind, processed, is_current, metadata, boundary)
  values (publish_release.folder, catalog ->> 'kind', (catalog ->> 'processed')::date, true,
          catalog - 'periods' - 'land_cover', st_setsrid(st_geomfromgeojson(boundary -> 'features' -> 0 ->> 'geometry'), 4326))
  returning id into rid;
  insert into periods
    select rid, p ->> 'id', (p ->> 'year')::int, p ->> 'season', p ->> 'status', (p ->> 'coverage')::real, p
    from jsonb_array_elements(catalog -> 'periods') p;
  insert into land_cover
    select rid, (l ->> 'year')::int, l from jsonb_array_elements(catalog -> 'land_cover') l;
  insert into hotspots
    select rid, f -> 'properties' ->> 'id', n, f -> 'properties' ->> 'season', f -> 'properties', st_setsrid(st_geomfromgeojson(f ->> 'geometry'), 4326)
    from jsonb_array_elements(hotspots -> 'features') with ordinality x(f, n);
  insert into places
    select rid, f -> 'properties' ->> 'name', f -> 'properties' ->> 'kind', st_setsrid(st_geomfromgeojson(f ->> 'geometry'), 4326)
    from jsonb_array_elements(places -> 'features') f;
  return rid;
end $$;
revoke execute on function public.publish_release from public, anon, authenticated;
grant execute on function public.publish_release to service_role;

-- Everything the web app needs at start-up, in the same shape as the bundled dataset.
create function public.current_release() returns jsonb language sql stable set search_path = public, extensions as $$
  select jsonb_build_object(
    'folder', r.folder,
    'catalog', r.metadata
      || jsonb_build_object('periods', (select jsonb_agg(p.document order by p.year, p.season) from periods p where p.release_id = r.id))
      || jsonb_build_object('land_cover', (select jsonb_agg(l.document order by l.year) from land_cover l where l.release_id = r.id)),
    'boundary', jsonb_build_object('type', 'FeatureCollection', 'features', jsonb_build_array(
      jsonb_build_object('type', 'Feature', 'properties', '{}'::jsonb, 'geometry', st_asgeojson(r.boundary)::jsonb))),
    'hotspots', jsonb_build_object('type', 'FeatureCollection', 'features', coalesce((
      select jsonb_agg(jsonb_build_object('type', 'Feature', 'properties', h.properties, 'geometry', st_asgeojson(h.geom)::jsonb) order by h.position)
      from hotspots h where h.release_id = r.id), '[]'::jsonb)),
    'places', jsonb_build_object('type', 'FeatureCollection', 'features', coalesce((
      select jsonb_agg(jsonb_build_object('type', 'Feature', 'properties', jsonb_build_object('name', p.name, 'kind', p.kind), 'geometry', st_asgeojson(p.geom)::jsonb) order by p.name)
      from places p where p.release_id = r.id), '[]'::jsonb)))
  from releases r where r.is_current
$$;
grant execute on function public.current_release to anon, authenticated;

-- Public bucket for the Cloud Optimized GeoTIFFs and samples.
insert into storage.buckets (id, name, public) values ('heat-watch', 'heat-watch', true) on conflict (id) do nothing;
