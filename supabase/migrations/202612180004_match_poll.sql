-- One active fixture. Keep the discovery cursor out of public tournament files.
create table cs_recovery.match_poll (
  singleton boolean primary key default true check(singleton),
  fixture_session uuid not null,
  slot bigint not null,
  cursor_index integer not null default 0,
  candidate uuid
);
alter table cs_recovery.match_poll enable row level security;
revoke all on cs_recovery.match_poll from public,anon,authenticated,service_role;

create function public.cs_match_poll(session_key uuid, tick bigint, match_key uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare answer jsonb; previous uuid;
begin
  if match_key is not null then
    update cs_recovery.match_poll set candidate=match_key
      where fixture_session=session_key and slot=tick;
    return null;
  end if;
  select candidate into previous from cs_recovery.match_poll where fixture_session=session_key for update;
  insert into cs_recovery.match_poll as p(fixture_session,slot)
    values(session_key,tick)
    on conflict(singleton) do update set
      fixture_session=session_key,slot=tick,
      cursor_index=case when p.fixture_session<>session_key then 0
        when p.candidate is not null then p.cursor_index else p.cursor_index+1 end,
      candidate=null
    where p.slot<tick
    returning jsonb_build_object('player',cursor_index,'candidate',previous) into answer;
  return answer;
end $$;
revoke all on function public.cs_match_poll(uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.cs_match_poll(uuid,bigint,uuid) to service_role;
