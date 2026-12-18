-- Website players have no Discord association until the bot verifies one.
alter table public.cs_players alter column discord_id drop not null;

create table cs_recovery.site_ticket (
  token uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
alter table cs_recovery.site_ticket enable row level security;
revoke all on cs_recovery.site_ticket from public,anon,authenticated,service_role;

create function public.cs_start_site_link() returns uuid
language plpgsql security definer set search_path='' as $$
declare issued uuid;
begin
  delete from cs_recovery.site_ticket where expires_at<=now();
  insert into cs_recovery.site_ticket default values returning token into issued;
  return issued;
end $$;
revoke all on function public.cs_start_site_link() from public,anon,authenticated;
grant execute on function public.cs_start_site_link() to service_role;

-- Called only after Steam has verified its signed response. Consume a ticket
-- and update one stable profile atomically. Never move a Discord association.
create function public.cs_finish_steam_link(site boolean, token_id uuid, verified_id text, nickname text, portrait text)
returns boolean language plpgsql security definer set search_path='' as $$
declare account text;
begin
  if site then
    delete from cs_recovery.site_ticket where token=token_id and expires_at>now();
    if not found then return false; end if;
  else
    delete from public.cs_logins where ticket=token_id and expires_at>now() returning discord_id into account;
    if account is null then return false; end if;
  end if;
  begin
    insert into public.cs_players as p(steam_id,display_name,avatar_hash,discord_id)
      values(verified_id,nickname,portrait,account)
      on conflict(steam_id) do update set
        display_name=excluded.display_name,
        avatar_hash=coalesce(excluded.avatar_hash,p.avatar_hash),
        discord_id=coalesce(p.discord_id,excluded.discord_id)
      where excluded.discord_id is null or p.discord_id is null or p.discord_id=excluded.discord_id;
    return found;
  exception when unique_violation then return false;
  end;
end $$;
revoke all on function public.cs_finish_steam_link(boolean,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.cs_finish_steam_link(boolean,uuid,text,text,text) to service_role;
