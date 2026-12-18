-- Access is tied to the server-assigned Supabase Auth role and a live session.
create function public.cs_admin_publisher(actor uuid, login_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets where name='cs_result_publisher'
  and exists(
    select 1 from auth.users u join auth.sessions s on s.user_id=u.id
    where u.id=actor and s.id=login_id and u.raw_app_meta_data->>'leaderboard_admin'='true'
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
    and s.created_at>now()-interval '12 hours' and (s.not_after is null or s.not_after>now())
  )
$$;
revoke all on function public.cs_admin_publisher(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cs_admin_publisher(uuid,uuid) to service_role;
create function public.cs_login_alias() returns text
language sql stable security definer set search_path='' as $$
  select email from auth.users where raw_app_meta_data->>'leaderboard_admin'='true'
    and deleted_at is null order by created_at limit 1
$$;
revoke all on function public.cs_login_alias() from public,anon,authenticated;
grant execute on function public.cs_login_alias() to service_role;
