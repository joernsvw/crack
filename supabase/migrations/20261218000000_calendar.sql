-- Gemeinsamer Kalender. Termine gehoeren einer Person oder beiden (owner_id leer).
-- Jede Person kann Lese-Links ihrer Handy-Kalender hinterlegen und deren Termine per Knopf holen.

-- Die Links sind geheim: Wer den Link kennt, kann den ganzen Kalender lesen. Deshalb sieht sie nur die Person selbst.
create table public.calendar_sources (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  url text not null check (char_length(url) <= 2000 and url ~ '^https://'),
  months_back int not null default 1 check (months_back between 0 and 24),
  months_ahead int not null default 12 check (months_ahead between 1 and 36),
  last_import_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, household_id)
);
create index calendar_sources_user_idx on public.calendar_sources (user_id);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  owner_id uuid references auth.users (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  location text check (location is null or char_length(location) <= 300),
  note text check (note is null or char_length(note) <= 4000),
  all_day boolean not null default false,
  -- Ganztaegig: Mitternacht UTC des Datums, Ende exklusiv.
  start_at timestamptz not null,
  end_at timestamptz not null,
  -- Zeitzone, in der eine Serie ihre Uhrzeit behaelt.
  tz text not null default 'Europe/Berlin' check (char_length(tz) between 1 and 60),
  -- Wiederholung als iCalendar-Regel, zum Beispiel FREQ=WEEKLY;UNTIL=20270131.
  rrule text check (rrule is null or char_length(rrule) <= 500),
  exdates timestamptz[] not null default '{}',
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  -- 'import': aus einem Handy-Kalender geholt, in der App nicht bearbeitbar.
  source text not null default 'app' check (source in ('app', 'import')),
  source_id uuid,
  ext_uid text check (ext_uid is null or char_length(ext_uid) <= 500),
  ext_recurrence_id timestamptz,
  ext_hash text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (end_at >= start_at),
  check ((source = 'import') = (source_id is not null and ext_uid is not null)),
  -- Wird der Link entfernt, verschwinden auch die daraus geholten Termine.
  foreign key (source_id, household_id) references public.calendar_sources (id, household_id) on delete cascade
);
create index calendar_events_household_idx on public.calendar_events (household_id, start_at);
-- Derselbe Termin eines Handy-Kalenders kann nur einmal vorkommen: keine Duplikate bei wiederholtem Import.
create unique index calendar_events_import_idx
  on public.calendar_events (source_id, ext_uid, coalesce(ext_recurrence_id, 'epoch'::timestamptz))
  where source = 'import';

alter table public.calendar_sources enable row level security;
alter table public.calendar_events enable row level security;
revoke all on public.calendar_sources from anon;
revoke all on public.calendar_events from anon;

create policy "Eigene Kalender-Links" on public.calendar_sources for all to authenticated
  using (private.is_member(household_id) and user_id = auth.uid())
  with check (private.is_member(household_id) and user_id = auth.uid());

create policy "Haushaltsmitglieder" on public.calendar_events for all to authenticated
  using (private.is_member(household_id))
  with check (private.is_member(household_id));

alter publication supabase_realtime add table public.calendar_events;
