# Steam history recovery

Apply migration 202612180001 after the custom-games and avatars migrations. It uses Supabase Cron, Vault and the HTTP extension. The existing Steam function inserts cs_players, which queues previously recorded cs_games in the same transaction. No changes to the bot installation are required. Avoid running a second worker from the older Mac updater.

Store the Leetify developer key in Vault as cs_leetify_key. A trusted service-role client can instead POST a JSON body with the api_key field to /rest/v1/rpc/cs_install_history_key over HTTPS once. It will never overwrite a key. Use Vault to rotate it. Do not place secrets in SQL, Git, logs or browser code.

Existing players get one initial scan for missing entries. New games do not enqueue work, so a later guest signup stays untracked. Only archived Supabase games with a match ID are eligible. The worker checks one match every 20 seconds and groups queued players per match. An unavailable key leaves work pending. Failed matches retry after five minutes, then every six hours. Ambiguous teams are never guessed.

Run these checks as the database owner.

```sql
select exists(select 1 from vault.secrets where name='cs_leetify_key') as configured;
select active,schedule from cron.job where jobname='cs-steam-history';
select last_error,count(*) as pending,min(due) from cs_recovery.pending group by last_error;
```

Pause or resume via the Supabase Cron dashboard. The queue survives pauses.

For local tests install @electric-sql/pglite in a development environment and run node supabase/history.test.cjs from the project root. SQL runs against an isolated database with simulated HTTP, Cron and Vault extensions.
