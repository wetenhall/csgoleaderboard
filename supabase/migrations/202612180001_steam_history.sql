-- Run as the project database owner. Only the queue is touched during Steam login.
create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
create extension if not exists supabase_vault with schema vault;
create schema if not exists cs_recovery;
revoke all on schema cs_recovery from public, anon, authenticated;
create table cs_recovery.pending (
  player_id uuid references public.cs_players(id) on delete cascade,
  match_id uuid references public.cs_games(match_id) on delete cascade,
  due timestamptz not null default now(),
  attempts integer not null default 0,
  last_error text,
  primary key (match_id,player_id)
);
create index on cs_recovery.pending(due);
create table cs_recovery.throttle (
  singleton boolean primary key default true check(singleton),
  resume_at timestamptz not null default now()
);
alter table cs_recovery.pending enable row level security;
alter table cs_recovery.throttle enable row level security;
insert into cs_recovery.throttle default values;

create function cs_recovery.enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into cs_recovery.pending(player_id,match_id)
  select new.id,g.match_id from public.cs_games g
  where g.finished_at <= now() and not g.players @> jsonb_build_array(jsonb_build_object('id',new.id))
  on conflict do nothing;
  return new;
end $$;
create trigger cs_steam_history after insert on public.cs_players
for each row execute function cs_recovery.enqueue();

-- Lock only after the HTTP request. Never replace scores or previously recorded stats.
create function cs_recovery.apply_match(mid uuid, payload jsonb) returns integer
language plpgsql set search_path='' as $$
declare
  g public.cs_games%rowtype;
  teams jsonb:=payload->'team_scores';
  roster jsonb:=payload->'stats';
  sides int[];
  sides_count int:=0;
  entry record;
  added int:=0;
  extra jsonb;
begin
  select * into strict g from public.cs_games where match_id=mid for update;
  if (payload->>'id'=mid::text and payload->>'data_source'='leetify_match'
    and (payload->>'finished_at')::timestamptz=g.finished_at
    and regexp_replace(lower(payload->>'map_name'),'^(de|cs)_','')=replace(lower(g.map),' ','')
    and jsonb_array_length(teams)=2 and cardinality(g.scores)=2
    and jsonb_array_length(roster)>=2
    and not exists(select 1 from jsonb_array_elements(roster) r where coalesce(r->>'steam64_id','') !~ '^[0-9]{17}$')
    and exists(select 1 from jsonb_array_elements(roster) r where r->>'initial_team_number'=teams->0->>'team_number')
    and exists(select 1 from jsonb_array_elements(roster) r where r->>'initial_team_number'=teams->1->>'team_number')
    and jsonb_array_length(roster)=(select count(distinct r->>'steam64_id') from jsonb_array_elements(roster) r)
    and teams->0->>'team_number'<>teams->1->>'team_number') is not true
  then raise exception 'Invalid Leetify result'; end if;

  -- Try both orientations. Scores alone cannot disambiguate a draw.
  for i in 0..1 loop
    if (teams->i->>'score')::int=g.scores[1] and (teams->(1-i)->>'score')::int=g.scores[2]
      and not exists(
        select 1 from jsonb_array_elements(g.players) a
        join public.cs_players p on p.id=(a->>'id')::uuid
        where not exists(select 1 from jsonb_array_elements(roster) r
          where r->>'steam64_id'=p.steam_id and r->>'initial_team_number'=
            teams->(case (a->>'side')::int when 0 then i else 1-i end)->>'team_number')
      )
    then
      sides:=array[(teams->i->>'team_number')::int,(teams->(1-i)->>'team_number')::int];
      sides_count:=sides_count+1;
    end if;
  end loop;
  if sides_count is distinct from 1 then raise exception 'Unverified team order'; end if;

  for entry in
    select q.player_id,r as row_data from cs_recovery.pending q
    join public.cs_players p on p.id=q.player_id
    join jsonb_array_elements(roster) r on r->>'steam64_id'=p.steam_id
    where q.match_id=mid and not g.players @> jsonb_build_array(jsonb_build_object('id',p.id))
  loop
    if ((entry.row_data->>'initial_team_number')::int=any(sides)) is not true or
       exists(select 1 from unnest(array['total_kills','total_deaths','total_assists']) k
         where coalesce(entry.row_data->>k,'') !~ '^[0-9]{1,3}$')
    then raise exception 'Incomplete performance'; end if;
    select jsonb_object_agg(label,entry.row_data->field) into extra
    from (values ('kd','kd_ratio'),('adr','dpr'),('multi2k','multi2k'),('multi3k','multi3k'),
      ('multi4k','multi4k'),('multi5k','multi5k'),('leetify','leetify_rating'),
      ('kast','kast_percentage'),('hltv','hltv_rating'),('performance','personal_performance')) f(label,field)
    where jsonb_typeof(entry.row_data->field)='number';
    g.players:=g.players || jsonb_build_array(jsonb_build_object(
      'id',entry.player_id,'backfilled',true,
      'side',array_position(sides,(entry.row_data->>'initial_team_number')::int)-1,
      'kills',(entry.row_data->>'total_kills')::int,'deaths',(entry.row_data->>'total_deaths')::int,
      'assists',(entry.row_data->>'total_assists')::int) || coalesce(extra,'{}'::jsonb));
    added:=added+1;
  end loop;
  if added>0 then update public.cs_games set players=g.players where match_id=mid; end if;
  return added;
end $$;

create function cs_recovery.tick() returns void
language plpgsql set search_path='' as $$
declare
  mid uuid;
  batch uuid[];
  api_key text;
  response extensions.http_response;
  reason text;
begin
  if not exists(select 1 from cs_recovery.pending where due<=now()) then return; end if;
  perform 1 from cs_recovery.throttle where resume_at<=now() for update skip locked;
  if not found then return; end if;
  select match_id into mid from cs_recovery.pending where due<=now() order by due,match_id limit 1;
  if mid is null then return; end if;
  select array_agg(player_id) into batch from cs_recovery.pending where match_id=mid;
  select decrypted_secret into api_key from vault.decrypted_secrets where name='cs_leetify_key';
  if nullif(api_key,'') is null then return; end if;
  begin
    perform set_config('http.curlopt_timeout_ms','10000',true);
    select * into response from extensions.http((
      'GET','https://api-public.cs-prod.leetify.com/v2/matches/'||mid::text,
      array[extensions.http_header('_leetify_key',api_key),extensions.http_header('Authorization','Bearer '||api_key)],
      null,null)::extensions.http_request);
    if response.status=200 then
      perform cs_recovery.apply_match(mid,response.content::jsonb);
      delete from cs_recovery.pending where match_id=mid and player_id=any(batch);
      return;
    end if;
    reason:='HTTP '||response.status;
    if response.status in (401,403,429) then
      update cs_recovery.throttle set resume_at=now()+interval '5 minutes';
    end if;
  exception when others then
    reason:='Fetch or verification failed';
  end;
  update cs_recovery.pending set attempts=attempts+1,last_error=reason,
    due=now()+case when attempts<2 then interval '5 minutes' else interval '6 hours' end
  where match_id=mid and player_id=any(batch);
end $$;
revoke all on all functions in schema cs_recovery from public,anon,authenticated;
revoke all on all tables in schema cs_recovery from public,anon,authenticated;

-- Service-only provisioning from a private environment. The key never appears in SQL text.
create function public.cs_install_history_key(api_key text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if length(api_key) not between 10 and 512 or api_key ~ '[[:space:]]' or api_key is null
    then return false; end if;
  perform pg_advisory_xact_lock(17916054);
  if exists(select 1 from vault.decrypted_secrets where name='cs_leetify_key') then return false; end if;
  perform vault.create_secret(api_key,'cs_leetify_key','Custom match history');
  return true;
end $$;
revoke all on function public.cs_install_history_key(text) from public,anon,authenticated;
grant execute on function public.cs_install_history_key(text) to service_role;

-- One-time catch-up. Subsequent guest appearances are never queued by new games.
insert into cs_recovery.pending(player_id,match_id)
select p.id,g.match_id from public.cs_players p cross join public.cs_games g
where g.finished_at<=now() and not g.players @> jsonb_build_array(jsonb_build_object('id',p.id))
on conflict do nothing;
select cron.schedule('cs-steam-history','20 seconds','select cs_recovery.tick()');
