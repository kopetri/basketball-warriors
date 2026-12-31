-- Mirror of the basketball-bund.net API. Owned by the sync worker; read-only for editors and the website.
-- Applied on every sync start, so every statement must be idempotent.
-- Surrogate text keys (instead of composite keys) because Directus needs a single primary key.

create table if not exists dbb_raw (
  id bigserial primary key,
  endpoint text not null,
  fetched_at timestamptz not null default now(),
  sha256 text not null,
  payload jsonb not null,
  unique (endpoint, sha256)
);

create table if not exists dbb_leagues (
  liga_id integer primary key,
  season_id integer not null,
  season_name text,
  name text not null,
  level text,
  updated_at timestamptz not null default now()
);

create table if not exists dbb_teams (
  team_permanent_id integer primary key,
  name text not null,
  short_name text,
  club_id integer,
  updated_at timestamptz not null default now()
);

create table if not exists dbb_games (
  match_id integer primary key,
  liga_id integer not null references dbb_leagues,
  match_day integer,
  match_no integer,
  kickoff_date date,
  kickoff_time time,
  home_team_id integer not null references dbb_teams,
  guest_team_id integer not null references dbb_teams,
  home_score integer,
  guest_score integer,
  quarters jsonb,
  confirmed boolean not null default false,
  cancelled boolean not null default false,
  forfeit boolean not null default false,
  venue_name text,
  venue_street text,
  venue_zip text,
  venue_city text,
  boxscore_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists dbb_standings (
  id text primary key,
  liga_id integer not null references dbb_leagues,
  team_permanent_id integer not null references dbb_teams,
  rank integer,
  games integer,
  wins integer,
  losses integer,
  points_for integer,
  points_against integer,
  points integer,
  minus_points integer,
  updated_at timestamptz not null default now()
);

-- Only players of our own team, and never anonymised ones.
create table if not exists dbb_persons (
  person_id integer primary key,
  first_name text,
  last_name text,
  updated_at timestamptz not null default now()
);

create table if not exists dbb_player_game_stats (
  id text primary key,
  match_id integer not null references dbb_games on delete cascade,
  team_permanent_id integer not null references dbb_teams,
  line integer not null,
  person_id integer references dbb_persons,
  points integer,
  fg2_made integer,
  fg3_made integer,
  ft_made integer,
  ft_attempted integer,
  fouls integer,
  eff integer,
  updated_at timestamptz not null default now()
);

create index if not exists dbb_player_game_stats_person on dbb_player_game_stats (person_id);

-- Internal area (login for the team): members, sessions, answers to trainings and games, rides, home game duties.
-- These tables are written by the website (role "web" gets INSERT/UPDATE/DELETE on them in sync.mjs), never by the sync.
-- No member data lives in the repo; the first admin is created by hand (README, "Internal area").
create table if not exists intern_members (
  id integer generated always as identity primary key,
  team_id integer not null,                -- a second team can join later without a rebuild
  username text not null unique,           -- login name, lower case
  first_name text not null,
  last_name text not null default '',
  jersey_number integer,
  role text not null default 'spieler' check (role in ('spieler', 'trainer', 'admin')),
  password_hash text,                      -- null until the invitation link was used
  show_name boolean not null default false,   -- the member's own choice in the profile: visible on the public site
  show_photo boolean not null default false,
  show_stats boolean not null default false,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
-- A member belongs to the roster entry (CMS players) with the same jersey number; that is how photo and the
-- visibility switches reach the public pages. One active member per number.
create unique index if not exists intern_members_number on intern_members (team_id, jersey_number) where jersey_number is not null and removed_at is null;

-- One-time links to set a password (invitation and reset). Only the SHA-256 of the token is stored.
create table if not exists intern_tokens (
  token_hash text primary key,
  member_id integer not null references intern_members on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by integer references intern_members on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists intern_sessions (
  token_hash text primary key,
  member_id integer not null references intern_members on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- event_key: "g-<match_id>" for a league game, "t-<YYYY-MM-DD>" for a training. No row means "open".
create table if not exists intern_responses (
  member_id integer not null references intern_members on delete cascade,
  event_key text not null,
  answer text not null check (answer in ('yes', 'no')),
  reason text check (reason in ('Arbeit', 'Urlaub', 'Privat', 'Sonstiges')),  -- fixed choices, no free text (no health data)
  updated_by integer references intern_members on delete set null,
  updated_at timestamptz not null default now(),
  primary key (member_id, event_key),
  check ((answer = 'no') = (reason is not null))
);

-- Trainings are a fixed weekly series; only single cancelled days are stored.
create table if not exists intern_cancelled_trainings (
  team_id integer not null,
  day date not null,
  cancelled_by integer references intern_members on delete set null,
  primary key (team_id, day)
);

-- Rides to away games: offers only, no phone numbers.
create table if not exists intern_rides (
  id integer generated always as identity primary key,
  match_id integer not null,
  driver_id integer not null references intern_members on delete cascade,
  origin text not null,
  depart_time time not null,
  seats integer not null check (seats between 1 and 8),
  created_at timestamptz not null default now(),
  unique (match_id, driver_id)
);
create table if not exists intern_ride_passengers (
  match_id integer not null,
  member_id integer not null references intern_members on delete cascade,
  ride_id integer not null references intern_rides on delete cascade,
  primary key (match_id, member_id)        -- one seat per person and game
);

-- Four duties per home game.
create table if not exists intern_duties (
  match_id integer not null,
  duty text not null check (duty in ('tablet', 'shotclock', 'scoreboard', 'helper')),
  member_id integer not null references intern_members on delete cascade,
  assigned_by integer references intern_members on delete set null,
  primary key (match_id, duty)
);
