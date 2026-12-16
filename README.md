# Counter-Strike friends tournament dashboard

See [Supabase setup](SUPABASE.md) for verified Steam check-in, automatic custom scoring and public player profiles.

Team setup now uses four stages: Game (Custom game or Discord event), Options (team size, format and maps), Players (load/select and confirm the roster), and Create teams (draw method, team creation and publishing). Only the active stage is displayed. Going back from an active draw requires discarding it; changing confirmed options or players requires confirmation again. Saved tournament management is collapsed below the stages.

Team setup supports 1v1, 2v2, 3v3, 4v4 and 5v5. Choose Groups → playoffs or Knockout → single elimination for any size. Random teams assigns the selected players instantly; wheel and case reel draws remain available. 3v3 and 4v4 also support manual teams, captain drafts and separate career records. Each tournament needs at least two complete teams. Single Game is available for 2v2, 3v3, 4v4 and 5v5, requiring exactly two complete teams. Random teams also selects the match map instantly. Double elimination remains available.

Discord event registration is supported through the companion [bot setup guide](discord-bot/README.md). Published events appear in the organiser's Team setup dropdown; select an event to load its roster automatically before drawing teams. The bot runs separately from GitHub Pages.

Typography uses bundled Rajdhani fonts from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/rajdhani), under the SIL Open Font License included in assets/fonts/OFL.txt. It provides a Counter-Strike-inspired style without requiring Stratum 2 font files or an external font service.

A static GitHub Pages dashboard for 1v1 (solo players), Duos (2 players) and Squads (5 players). Draw teams with a wheel, choose maps and 0–4 groups, run fixtures, record scores and player stats, and display standings and awards.

## Publish your own copy

1. Fork this repository, or copy its files (including .github/workflows) into a repository you own. If cloning locally, push to your own repository.
2. For a fresh tournament, replace tournament.json with tournament.example.json (copy its contents, keeping the filename tournament.json). This removes the example/copy’s players, results and branding from your new site.
3. Enable GitHub Actions if prompted. In Settings → Pages, set the source to GitHub Actions.
4. Push to your default branch, or run the Publish tournament workflow manually on that branch.
5. Open the URL shown by the Pages deployment. The build reads GITHUB_REPOSITORY and GITHUB_REF_NAME automatically, so saves target your own repository and deployed branch. Custom domains work with this workflow too.

Only the default branch deploys. No repository owner or API token needs to be placed in source code or Actions secrets.

## Connect as organiser

Open the top-right settings cog and follow the token instructions. Create a fine-grained token as the repository owner, select only your dashboard repository and grant Contents: Read and write. Organisation policies may require approval. A token cannot grant access your account does not already have.

Paste it into the dashboard and connect. Team setup and the header settings cog appear after connection. Remember on this device uses browser local storage, scoped to the repository, and reconnects after refresh or reopening the browser; disconnect clears it. Temporary network failures keep the saved connection key. Never commit tokens or include them in URLs.

## Run a tournament

- In Team setup, select 1v1, Duos or Squads, pick maps and load one unique player name per line.
- Lock the player pool and spin to fill teams. Expand draw fills the browser page; Escape exits.
- Choose 0 groups for straight knockout or 1–4 balanced groups with at least two teams per group. The top two advance. Byes fill uneven brackets; with three groups, Group A and B winners receive playoff byes.
- Review team names and map assignments, then publish. Publishing a draw replaces the current tournament after confirmation.
- In Fixtures, enter rounds and optional kills/deaths/assists. Group ties count as draws; tied knockout games require a tiebreak winner. Correcting results can clear affected later results after confirmation.
- The cog beside PRIVATE TOURNAMENT opens a lightbox to edit the top header and banner. Clear tournament removes tournament data while preserving headers and the organiser connection.

Saves update tournament.json through GitHub’s Contents API. Other viewers receive changes automatically after deployment. File-SHA checks reject concurrent edits: reload saved data before retrying. Published names and stats are public.

## Local development

Run node --test tournament.test.cjs and node build.cjs. Serve _site with a local static server. Local builds are read-only unless you set GITHUB_REPOSITORY to owner/repository and GITHUB_REF_NAME to the target branch before building. Never put a token in these variables.

The production bootstrap is generated from tournament.json. tournament.js is a legacy regression fixture and local fallback. Builds version asset filenames to avoid stale caches.

Standard owner.github.io/project hosting can also infer its repository from the URL when build metadata is absent, defaulting to main. Use the workflow or explicit build variables for custom domains, non-main branches or nonstandard hosting paths.

1v1 fixtures have no assigned map: choose maps when you join the server. Each player occupies their own team slot and is shown by name in standings and fixtures. Duos and Squads retain selectable map pools.

The public Register tab embeds the Google Form configured in index.html. Responses remain in Google Forms; they do not automatically enter the tournament player pool. When copying this dashboard, replace both registration URLs with your own published form link.


Link directly to registration by appending #register to your deployed site URL. Public tabs open from their URL fragment, and switching tabs updates the shareable URL without reloading the form.


In the settings cog, Registration open controls whether the Register tab and embedded form appear. Save & publish settings applies it after deployment. Disabled registration links fall back to the leaderboard. The separate Google Forms link remains active unless responses are closed in Google Forms.


Registration open also switches the public page mode: on shows registration and hides the tournament summary, leaderboard, fixtures and stats; off shows the tournament pages and hides registration. The settings cog stays available for connection; Team setup and page settings are accessible to connected organisers. Links to hidden tabs fall back to the active mode.


For 1v1, select 1–4 groups before locking the player pool. The wheel assigns players to groups in rotation; group sizes differ by at most one. Group count stays locked until the draw is reset, and published groups preserve every wheel assignment. The top two players from each group qualify for knockouts; maps are chosen in the server.


During registration mode, connected organisers can still view the tournament summary, leaderboard, fixtures and stats. Disconnecting hides these sections immediately. This is UI visibility, not private storage: tournament data remains public in the repository and deployed files.


In 1v1, match scores are kills. Each player receives kills equal to their score and deaths equal to the opponent score; assists are zero. Stats and awards derive these values for existing results too, while saving a result records them automatically. Duos and Squads retain optional manual player stats.


## Match night, history and career records

The leaderboard shows Playing now and the next two ready fixtures, including the map and player roster. A connected organiser can mark a ready fixture as playing, or clear that status. Saving its result clears the playing status automatically. Fixtures awaiting qualification are held out of the queue.

After all required games finish (including a double-elimination reset final when needed), use Archive & start new tournament in Team setup. Give the cup a name and confirm. A single GitHub save appends an immutable snapshot to history in tournament.json and clears the current tournament. Headers and registration preferences stay in place. Previous archives survive new draws and Clear tournament. Clearing or replacing a cup without archiving does not create a history entry.

History lists cup winners, final scores, every played fixture and recorded player stats. Stats includes all-time records from archived cups, with separate 1v1, Duos and Squads tables. Players are matched by normalized display name, ignoring case and surrounding spaces: keep names consistent across cups. Trophies count tournament wins, and match wins include knockout tiebreaks. K/D totals only games with recorded player stats; missing stats are shown as unavailable rather than zero. For 1v1, kills and deaths come from the match scores.

Download champion card on the leaderboard or inside an archived cup generates a 1200 × 1080 PNG locally in the browser. It includes branding, cup name, winning players, final score and the podium (including joint third places and match records); no image service is required.

Viewer pages check the deployed tournament.json every 30 seconds and show the last check time. Results arrive after the normal Pages deployment. Hidden tabs pause checks and check again when visible. Connected organisers and active editing/draw sessions pause automatic replacement; Reload latest saved tournament explicitly loads the latest repository version. Existing SHA conflict checks protect concurrent saves.

Team setup includes a Saved players picker populated from every archived cup, across all tournament types. Search names, select returning players, then Add selected & load pool. Selected names merge with the text area, preserving typed new players and removing duplicates regardless of case or surrounding spaces. The combined pool loads with everyone selected; use the pool checkboxes to adjust attendance. The picker is locked during a draw. Archiving a cup makes its players available automatically; clearing the current tournament keeps them through its archives.

Connected organisers can manage archives in History: expand a cup and choose Delete archived cup, or choose Clear all history above the list. Each action asks for confirmation and saves through the usual GitHub SHA conflict protection. Career records and Saved players are recalculated from the remaining archives. Current tournament teams, results, headers and typed player-pool entries are preserved. Archive removal is published for all viewers after deployment; the repository commit history still contains earlier versions.

Squads (5v5) wheel draws fill teams in rotation: Team 01, Team 02, Team 03 (when present), then back to Team 01. Each team receives one player per pass until it has five. The live roster, reveal announcement and published groups or elimination fixtures use the same assignments. Duos keep their existing draw order.

For a custom 5v5 game, choose Squads and Tournament format: Single Game. Select exactly ten players, draw two squads in rotation, then publish one fixture using a map from the selected pool. Group settings are hidden for this format. Scores and individual player stats work as usual.

In Squads / Single Game, completing the player draw changes the wheel to the selected map pool. Spin for map before publishing. Changing the map pool clears that pick and requires a new map spin. The leaderboard shows the chosen map with the two squads.

Game-night tools:
- In Team setup, choose Spin the wheel or Create teams manually for Duos and Squads. Manual mode provides team names and one selector per player slot; each selected player must be assigned exactly once. Click Use these teams, choose the format/map and publish. Editing assignments invalidates the prepared teams until you apply them again. The former review, balancing and captain selection controls have been removed. Existing saved captain labels remain visible.
- Squads / Single Game supports map vetoes instead of a wheel. The organiser records alternating team bans from the selected pool; the last remaining map is selected. Changing the pool or selection method resets the veto. With only one map, confirm it directly.
- Rematch retains squads and returns to map selection. Publishing archives the completed previous game and its original stats, then starts a fresh fixture. An unfinished match is replaced without creating an archive. Reloading or changing the saved match while preparing a rematch requires starting the rematch again.
- Copy match details for Discord includes the selected fixture, teams, captains and any score. If clipboard access is unavailable, a dialog offers selectable text.
- Settings accepts an optional public server hostname/IP and port. Copy server connection copies its console command. Server settings survive tournament clearing and rematches.
- Recent custom matches displays the current completed 5v5 game and up to eight archived custom matches, with maps, scores and winners. History remains the full record; deleting an archive also removes it from recent results.

Auto spin sits beside the spin button and is off by default. Enabling it starts an available spin and waits two seconds after each completed selection before continuing. It also completes the map wheel for a Single Game game, but does not perform map vetoes or publish automatically. Turning it off cancels the next spin; an animation already running finishes normally. Resetting, disconnecting or publishing switches auto spin off.

Draw animation in the draw toolbar switches between Spinning wheel and Case-opening reel. The reel slides player or map cards beneath a fixed gold marker, using the same random result as the wheel. Both styles support auto spin, sound, expanded view and reduced-motion preferences. The animation selector is disabled during a spin.

Captain case draft is another Team creation option for exactly two Duos (4 players) or Squads (10 players). Lock the player pool, choose two different captains, then start the draft. Captains occupy the first slot on their own team. The remaining players are shuffled into numbered, face-down cases; the organiser clicks a case on behalf of the indicated captain. Each reveal adds its player to that captain's team, alternating turns until both teams are full. Cases cannot be reopened. Expanded view supports the entire draft; for Squads / Single Game, select the map afterwards and publish as usual. Captain labels remain in match details and Discord exports. Reset draw discards an unpublished draft.

Leetify imports: In the organiser Fixture Import tab, use Leetify matches to find recent games from a saved profile or paste a match-details URL/UUID. The browser reads the official public API on demand; no API key or bot change is required. History entries are summaries, so loading a match fetches its full teams and K/D/A. Saved Steam64 profile links (and resolved Leetify UUID links) suggest leaderboard players. Review every player, both teams, map and date before importing. Importing saves the confirmed result, preserves FACEIT name links, and supports the existing duplicate checks, replacement confirmation and undo flow. Private/unregistered profiles, unprocessed demos, incomplete stats and API rate limits can prevent an import. No recent-match feed is published to GitHub. Official API: https://api-public-docs.cs-prod.leetify.com/ . Attribution badge: official Leetify developer guidelines asset, unmodified.
