# Collect results

Supabase Cron calls collect-results once per minute. The only supported source is the main branch of wetenhall/csgoleaderboard. The endpoint ignores request bodies and validates a private scheduler ticket through a service-role-only RPC before any GitHub or Leetify request. Use verify_jwt=false for this function only. Never put the ticket or either provider key into the cron command, source or deployment bundle.

Apply the collection migration after Steam history recovery. Provision cs_result_publisher in Vault with a fine-grained repository Contents read/write token. Vault also needs cs_leetify_key. For a different deployment change the project URL and repository before applying. To pause, disable the cs-collect-results Cron job.

For a new build, run from the repository root with esbuild available.

```sh
esbuild supabase/functions/collect-results/index.mjs --bundle --platform=node --format=esm --target=es2022 --define:document=undefined --external:./scoreboard-image.cjs --minify --banner:js="import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" --outfile=output/collector.mjs
node --test supabase/collector.test.mjs discord-bot/custom-games.test.cjs
COLLECTOR_TEST_BUNDLE=../output/collector.mjs node --test supabase/collector.test.mjs
```

Deploy the resulting bundle as the index.js entrypoint. This packages the score validation and tournament functions without running a Discord client. Rebuild after changes to the shared code.

New tracking requests use cloudSession and cloudMatchId in the repository so legacy bot instances ignore them. The website converts these fields on load and publish. Confirm a supported game with at least one linked player. Each linked Steam ID must match the correct side. Guests count towards team size but get no stats. If profile histories omit the game, use the organiser link field. Discord messages are not read by this job. Saved draws with no verified player IDs support score-only matching. Knockout ties require organiser intervention.

Check the last attempt without selecting the private runner column.

```sql
select attempted_at,status,next_scan from cs_recovery.collector;
```
