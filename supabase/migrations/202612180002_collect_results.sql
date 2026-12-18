-- The scheduler and Edge Function authenticate independently. No repository or API keys in cron.
create table cs_recovery.collector (
  singleton boolean primary key default true check(singleton),
  runner uuid not null default gen_random_uuid(),
  attempted_at timestamptz,
  status text,
  next_scan timestamptz not null default now()
);
alter table cs_recovery.collector enable row level security;
revoke all on cs_recovery.collector from public,anon,authenticated,service_role;
insert into cs_recovery.collector default values;

create function public.cs_install_publisher(token text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if token is null or token !~ '^github_pat_[A-Za-z0-9_]+$' then return false; end if;
  perform pg_advisory_xact_lock(17916055);
  if exists(select 1 from vault.decrypted_secrets where name='cs_result_publisher') then return false; end if;
  perform vault.create_secret(token,'cs_result_publisher','Publish leaderboard results');
  return true;
end $$;
revoke all on function public.cs_install_publisher(text) from public,anon,authenticated;
grant execute on function public.cs_install_publisher(text) to service_role;

create function public.cs_collector_config(ticket uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'github',(select decrypted_secret from vault.decrypted_secrets where name='cs_result_publisher'),
    'leetify',(select decrypted_secret from vault.decrypted_secrets where name='cs_leetify_key')
  ) from cs_recovery.collector where runner=ticket
$$;
revoke all on function public.cs_collector_config(uuid) from public,anon,authenticated;
grant execute on function public.cs_collector_config(uuid) to service_role;

create function cs_recovery.collect_results() returns void
language plpgsql set search_path='' as $$
declare
  ticket uuid;
  reply extensions.http_response;
  outcome text;
begin
  select runner into ticket from cs_recovery.collector where next_scan<=now() for update skip locked;
  if ticket is null or not exists(select 1 from vault.secrets where name='cs_result_publisher') then return; end if;
  begin
    perform set_config('http.curlopt_timeout_ms','45000',true);
    select * into reply from extensions.http((
      'POST','https://tjntdsolhmkyxegbphpx.supabase.co/functions/v1/collect-results',
      array[extensions.http_header('x-collector-ticket',ticket::text)],'application/json','{}'
    )::extensions.http_request);
    outcome:=case when reply.status=200 and reply.content in
      ('idle','waiting','scanned','published','archived','invalid-link','tiebreak') then reply.content
      else 'HTTP '||reply.status::text end;
  exception when others then outcome:='Connection failed';
  end;
  update cs_recovery.collector set attempted_at=now(),status=outcome,
    next_scan=now()+case when outcome='HTTP 429' then interval '5 minutes' else interval '45 seconds' end;
end $$;
revoke all on function cs_recovery.collect_results() from public,anon,authenticated,service_role;
select cron.schedule('cs-collect-results','* * * * *','select cs_recovery.collect_results()');
