// Newest releases first. Dates use the project calendar.
(()=>{
  const updates=[
    ["2026-12-22","Keep playing while scores arrive",[
      "Publish the next game without losing a confirmed match. The previous lineup stays in Unscored while Supabase continues checking for its result. A verified score moves it into match history without changing the game in progress.",
      "Organisers can paste a missing Leetify link into the previous match in Unscored."
    ]],
    ["2026-12-21","Publishing Discord teams",[
      "Publishing a new single game retries once if only the previous server details changed. If another organiser edited the match, the expanded draw now offers to reload the saved match while keeping your teams."
    ]],
    ["2026-12-18","Steam registration on the website",[
      "Use Link Steam on Player stats to create a public stats profile or refresh an existing one. Previous recorded games are checked automatically for new profiles.",
      "Join Discord match servers without storing the server password on the leaderboard.",
      "Added this changelog to the footer, with a month filter covering the project from launch."
    ]],
    ["2026-12-18","Match results and admin tools",[
      "Confirm a match when the teams and map are final. Editing a lineup or preparing a rematch no longer starts a new history entry.",
      "Match finished starts one Leetify check per minute for 20 minutes, then one every three minutes for two hours. Without a click, checks start after 70 minutes and repeat every five minutes.",
      "Admins can see the next scheduled check on Match. Supabase now handles automatic result collection, score publishing and recovery of previous Steam stats.",
      "Sign in through the Login window to manage events, settings and the waiting screen. Publishing credentials stay on the server.",
      "Open a recent map card or a match in a player profile to jump to its expanded scoreboard. Map backgrounds have a dark overlay for readability.",
      "Find pending games under Unscored. Organisers can add a Leetify link, import scores for older draws, or remove and restore individual timeline entries."
    ]],
    ["2026-12-18","Player profiles and bragging rights",[
      "Compare player form, map frequency and recent results. Wider player profiles include a kills and deaths chart, per-game averages and match award counts.",
      "Browse gold portrait cards in a scrolling awards carousel. Hover to pause, open a winner’s profile or see joint winners.",
      "Expanded matches show up to 12 awards, including Match MVP, Damage Dealer, Elite Operator, The Executioner, Survivor and awards for two to five kills in a round.",
      "New Steam registrations recover eligible stats from recorded Leetify games. Historical scoreboards update as results are recovered.",
      "The main menu now groups Match, Match history, Player stats and Fixtures in that order."
    ]],
    ["2026-12-17","One timeline for every format",[
      "Browse results newest first, filter by team size from 1v1 to 10v10 or open a tournament to see its fixtures. Empty filters stay hidden.",
      "Expand a match to see both teams in stacked score tables. Select a player’s name or Steam portrait to open their stats.",
      "Restored 27 October matches and separated 131 older 5v5 draw revisions from confirmed results. Unplayed reshuffles stay out of the main timeline.",
      "Player stats now combines the leaderboard and Steam profiles. Switch between all-time records and the current tournament.",
      "Steam avatars appear in lineups and history. Guest portraits repeat for larger teams so every slot has an image.",
      "Improved Discord match-link detection in messages, embedded reports and buttons. Retrying Discord updates no longer resets the draft."
    ]],
    ["2026-12-16","Steam check-in and custom game stats",[
      "Added optional Steam verification through Discord, guest registration and public player profiles with Steam names and avatars.",
      "Custom results are stored in Supabase. Leetify imports verify Steam identities, map, teams and match timing. Organisers can supply a missing result link.",
      "Added per-game performance averages, including damage, ratings and multi-kill rounds when available. Guests can play without personal stats.",
      "Discord events appear newest first. Refresh a roster without losing the selected event, set team size from the roster and move full teams into voice channels for games larger than 5v5."
    ]],
    ["2026-12-02","Live draws in Discord",[
      "Open a watch party or follow team creation in a Discord Activity. Spectators can follow the waiting screen, player picks, map selection and published match.",
      "Added synchronised wheel and case sounds, music and individual mute controls. Voice members can receive registration and watch party alerts.",
      "Combined players and team creation into one step and moved rivalry pairings into the live reveal."
    ]],
    ["2026-11-28","Mobile navigation",[
      "Grouped organiser pages in a responsive Admin menu and adjusted the match action buttons for smaller screens."
    ]],
    ["2026-11-27","Game night presentation and new draws",[
      "Added Rivalry Draw, ten-star Balanced Reveal, animated team reshuffles and an expanded draft stage. Undo player picks or return to editing before publishing.",
      "Added Discord map voting, veto undo, illustrated map choices and a shared reveal for the selected map.",
      "The waiting screen and match banners now cycle through map views. Teams have faction logos, player portraits and animated reveals.",
      "Added setup music with remembered volume, quieter menu sounds and clearer controls for live draws.",
      "Fixtures highlights the next match. Refreshed Discord team previews, player comparisons, archives and setup panels with charcoal backgrounds and amber accents."
    ]],
    ["2026-11-26","Lineup changes and map artwork",[
      "Swap players before publishing a single game. Map screenshots and faction insignias now appear behind the matchup."
    ]],
    ["2026-10-29","Grand finals and broadcast tools",[
      "Double-elimination grand finals became a best-of-three series. The first team to two wins takes the title.",
      "Added a fullscreen waiting screen for broadcasts and a second row of team awards."
    ]],
    ["2026-10-28","FACEIT match discovery",[
      "Refresh the FACEIT queue and filter recent matches before importing a result."
    ]],
    ["2026-10-16","Discord game management",[
      "Added substitutes, waiting lists, fixture announcements, recaps, team voice sorting and server-ready alerts.",
      "Registered players can vote for captains. Organisers can request a vote, use the winners during setup and cancel events with a private confirmation.",
      "Introduced the /csgame, /cspublish and /csadmin commands."
    ]],
    ["2026-10-15","Server connections and fixture imports",[
      "Join from the match page or Discord using the Steam launcher, with a copyable connect command as a fallback. Organisers can paste server details after the draw.",
      "Added a dedicated fixture import inbox for FACEIT and Leetify, player name and profile links, result undo and Discord score cards.",
      "Published teams appear beneath Discord registration with generated team images. Full-roster checks help prevent incomplete events.",
      "Added custom registration text, separate organiser navigation, clearer setup steps and team rosters beneath group standings."
    ]],
    ["2026-10-14","Discord registration and guided setup",[
      "Create and publish Discord events, load a roster and lock the player pool before drawing. Organisers can also manage saved players and enter names manually.",
      "Added instant random assignment, a skip option and single games for 2v2, 3v3 and 4v4 alongside 5v5.",
      "Captain drafts gained crate artwork. Expanded draws keep map vetoes, sound and publishing controls in view."
    ]],
    ["2026-10-12","Tournament formats and game nights",[
      "Added solo, duo and squad play, group qualification settings, straight knockouts and double elimination with connected brackets.",
      "Build teams manually, spin a fullscreen wheel or open cases. Added alternating captain picks, optional sounds, auto-spin and live player reveals.",
      "Added standalone 5v5 games, map pools, a map wheel, vetoes, rematches and shareable match images.",
      "Enter scores and player stats, resolve draws and tiebreaks, and see podiums, player awards and team awards. Solo scores calculate individual stats automatically.",
      "Save completed cups, reuse archived players, browse career records and download a champion card with podium results.",
      "Opened player registration and introduced organiser settings, custom headers, public result publishing and separate views for setup, standings, fixtures and stats."
    ]],
    ["2026-09-28","First tournament launch",[
      "The first release brought eight teams through group play and playoffs with a Counter-Strike scoreboard. Versioned site files helped players see the latest design after each update."
    ]]
  ];
  const dialog=document.getElementById('changelog');
  const months=document.getElementById('change-months');
  const list=document.getElementById('change-list');
  const label=(date,options)=>new Date(date+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',...options});
  function add(parent,tag,text){
    const item=document.createElement(tag);
    if(text)item.textContent=text;
    parent.append(item);
    return item;
  }
  function show(key){
    for(const b of months.children)b.setAttribute('aria-pressed',String(b.value===key));
    list.replaceChildren();
    for(const [date,title,points] of updates){
      if(!date.startsWith(key))continue;
      const row=add(list,'article');
      add(row,'time',label(date,{day:'numeric',month:'short',year:'numeric'})).dateTime=date;
      const body=add(row,'div');
      add(body,'h3',title);
      const items=add(body,'ul');
      for(const point of points)add(items,'li',point);
    }
    dialog.scrollTop=0;
  }
  for(const key of ['',...new Set(updates.map(([date])=>date.slice(0,7)))]){
    const button=add(months,'button',key?label(key+'-01',{month:'short',year:'numeric'}):'All');
    button.type='button';
    button.className='secondary';
    button.value=key;
    button.onclick=()=>show(key);
  }
  document.getElementById('open-changelog').onclick=()=>{
    show('');
    dialog.showModal();
  };
})();
