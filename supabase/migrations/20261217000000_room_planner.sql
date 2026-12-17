-- Raumplaner: ein Raum je Haushalt, beliebig viele Versionen, Moebel je Version.
-- Jedes Moebel ist eine eigene Zeile, damit zwei Personen gleichzeitig verschiedene Moebel bewegen koennen.

create table public.rooms (
  household_id uuid primary key references public.households (id) on delete cascade,
  -- Raumform, Tueren, Fenster, Steckdosen. In allen Versionen gleich.
  layout jsonb not null check (jsonb_typeof(layout) = 'object'),
  -- Kennung des Geraets, das zuletzt geschrieben hat: Es ueberspringt sein eigenes Echo.
  client_id text,
  updated_at timestamptz not null default now()
);

create table public.room_versions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- "Aktuell": der echte Ist-Zustand, genau einmal je Haushalt.
  is_base boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, household_id)
);
create index room_versions_household_idx on public.room_versions (household_id);
create unique index room_versions_base_idx on public.room_versions (household_id) where is_base;

create table public.room_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  version_id uuid not null,
  kind text not null check (kind in ('floor', 'wall', 'ceiling')),
  type text not null check (char_length(type) between 1 and 40),
  name text not null check (char_length(name) between 1 and 60),
  -- Mitte der Grundflaeche, Masse und Unterkante in cm, Drehung in Grad.
  x double precision not null,
  y double precision not null,
  w double precision not null check (w > 0),
  d double precision not null check (d > 0),
  h double precision not null check (h > 0),
  z double precision not null default 0,
  rot double precision not null default 0,
  color text not null default '#f3f1ec',
  props jsonb not null default '{}' check (jsonb_typeof(props) = 'object'),
  sort_order int not null default 0,
  client_id text,
  updated_at timestamptz not null default now(),
  foreign key (version_id, household_id) references public.room_versions (id, household_id) on delete cascade
);
create index room_items_household_idx on public.room_items (household_id);
create index room_items_version_idx on public.room_items (version_id);

do $$
declare
  t text;
begin
  foreach t in array array['rooms', 'room_versions', 'room_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format(
      'create policy "Haushaltsmitglieder" on public.%I for all to authenticated
         using (private.is_member(household_id))
         with check (private.is_member(household_id))',
      t
    );
  end loop;
end;
$$;

alter publication supabase_realtime add table public.rooms, public.room_versions, public.room_items;
