create table public.cs_players (
  id uuid primary key default gen_random_uuid(),
  discord_id text unique not null,
  steam_id text unique not null check (steam_id ~ '^[0-9]{17}$'),
  display_name text not null check (length(display_name) between 1 and 40)
);
create table public.cs_logins (
  discord_id text primary key,
  ticket uuid unique not null default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create table public.cs_games (
  session_id uuid primary key,
  match_id uuid unique not null,
  finished_at timestamptz not null,
  map text not null,
  scores integer[] not null,
  players jsonb not null
);
alter table public.cs_players enable row level security;
alter table public.cs_logins enable row level security;
alter table public.cs_games enable row level security;
revoke all on public.cs_players, public.cs_logins, public.cs_games from public, anon, authenticated;
grant all on public.cs_players, public.cs_logins, public.cs_games to service_role;

-- Only public player UUIDs and game statistics leave the database.
create function public.cs_archive() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'players', coalesce((select jsonb_object_agg(id,display_name) from public.cs_players),'{}'),
    'games', coalesce((select jsonb_agg(jsonb_build_object(
      'date',finished_at,'map',map,'scores',scores,'players',players
    ) order by finished_at desc) from public.cs_games),'[]')
  )
$$;
revoke all on function public.cs_archive() from public;
grant execute on function public.cs_archive() to anon, authenticated;
