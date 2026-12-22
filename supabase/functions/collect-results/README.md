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

Apply the match_poll migration before deploying the scheduled collector. An organiser can mark an active tracked match finished. From the next cron minute the collector checks once per minute for 20 minutes, then once every three minutes for two hours and stops. Without that click, it checks every five minutes from minute 70 until 24 hours after confirmation. A supplied match ID bypasses discovery. The existing two-hour match finish validation still applies.

Each discovery slot uses at most one Leetify request. The private poll record rotates through linked players and saves a unique candidate for verification on the next slot. The record has no client RLS policies by design. Only the service-role RPC can claim a slot. Historical recovery has its own schedule.

Check the last attempt without selecting the private runner column.

```sql
select attempted_at,status,next_scan from cs_recovery.collector;
```

Publishing a new draw through the dashboard preserves a confirmed, unscored single game in pendingGames. Each entry contains its original tracking session and a tournament snapshot without server details. Apply the concurrent_matches migration to keep independent discovery cursors. The existing schedule applies per game. Hidden entries pause. The collector writes one result at a time using the original GitHub revision, removes the matching queued session and appends its scored history entry. A supplied link can still be verified after automatic checks finish.
