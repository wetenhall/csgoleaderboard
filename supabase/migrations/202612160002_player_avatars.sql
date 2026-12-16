alter table public.cs_players add column avatar_hash text check (avatar_hash ~ '^[0-9a-f]{40}$');
create or replace function public.cs_archive() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'players', coalesce((select jsonb_object_agg(id,display_name) from public.cs_players),'{}'),
    'avatars', coalesce((select jsonb_object_agg(id,avatar_hash) from public.cs_players where avatar_hash is not null),'{}'),
    'games', coalesce((select jsonb_agg(jsonb_build_object(
      'date',finished_at,'map',map,'scores',scores,'players',players
    ) order by finished_at desc) from public.cs_games),'[]')
  )
$$;
