const {randomUUID}=require('node:crypto');
const {resolveTournament}=require('../app.js');
const {applyResult}=require('../manager.js');
const {normalizeLeetifyMatch,leetifyMatchId}=require('../fixture-import.js');
const {steamRegistrationProfile}=require('./player-profile.cjs');
function avatarHash(url){
  return /^https:\/\/avatars(?:\.[a-z0-9-]+)?\.steamstatic\.com\/([a-f0-9]{40})(?:_medium|_full)?\.jpg$/.exec(url)?.[1];
}

const mapKey=s=>String(s||'').toLowerCase().replace(/^(de|cs|ar)_/,'').replace(/\s/g,'');
const hour=3600000;
function archiveStats(row,id,side){
  // The archive is public. Only copy explicitly supported numeric stats.
  const entry={id,side,kills:row.total_kills,deaths:row.total_deaths,assists:row.total_assists};
  const fields={kd:'kd_ratio',adr:'dpr',multi2k:'multi2k',multi3k:'multi3k',
    multi4k:'multi4k',multi5k:'multi5k',leetify:'leetify_rating',
    kast:'kast_percentage',hltv:'hltv_rating',performance:'personal_performance'};
  for(const [key,field] of Object.entries(fields)){
    if(Number.isFinite(row[field]))entry[key]=row[field];
  }
  return entry;
}
function candidate(raw,session,teams,source,now=Date.now()){
  const finish=Date.parse(raw.finished_at),open=Date.parse(session.at);
  // The public match response generally provides only a finish timestamp.
  if(!source || /^(matchmaking|faceit|premier|competitive)$/i.test(source) ||
     raw.data_source!==source || !mapKey(session.map) || mapKey(raw.map_name)!==mapKey(session.map) ||
     !(finish>open && finish<=now && finish<=open+2*hour))return;
  if(raw.started_at!=null && !(Date.parse(raw.started_at)>=open && Date.parse(raw.started_at)<finish))return;
  const game=normalizeLeetifyMatch(raw);
  const stats=new Map(raw.stats.map(p=>[p.steam64_id,p]));
  const tracked=teams.flat().filter(Boolean);
  if(!tracked.length || stats.size!==raw.stats.length || stats.size!==teams.flat().length ||
     new Set(tracked.map(p=>p.steam_id)).size!==tracked.length)return;
  const numbers=teams.map(team=>stats.get(team.find(Boolean)?.steam_id)?.initial_team_number);
  for(const side of [0,1]){
    if(!teams[side].some(Boolean))numbers[side]=raw.team_scores.find(t=>t.team_number!==numbers[1-side])?.team_number;
    if(raw.stats.filter(p=>p.initial_team_number===numbers[side]).length!==teams[side].length)return;
  }
  if(numbers.some(n=>n==null) || numbers[0]===numbers[1])return;
  const players=[];
  for(const [side,team] of teams.entries()){
    for(const p of team){
      if(!p)continue;
      const row=stats.get(p.steam_id);
      if(row?.initial_team_number!==numbers[side])return;
      players.push(archiveStats(row,p.id,side));
    }
  }
  return {session_id:session.id,match_id:game.matchId,finished_at:raw.finished_at,map:session.map,
    scores:numbers.map(n=>raw.team_scores.find(t=>t.team_number===n).score),players};
}

// Older draws have names only. Never assign personal stats from a name match.
function savedDrawScore(raw,draw,source,now=Date.now()){
  const end=Date.parse(raw.finished_at),start=Date.parse(draw.at);
  if(!source || /^(matchmaking|faceit|premier|competitive)$/i.test(source) ||
    raw.data_source!==source || raw.id!==draw.leetifyMatchId ||
    !mapKey(draw.map) || mapKey(raw.map_name)!==mapKey(draw.map) ||
    !(end>start && end<=start+2*hour && end<=now) ||
    (raw.started_at!=null && !(Date.parse(raw.started_at)>=start && Date.parse(raw.started_at)<end)))return;
  const game=normalizeLeetifyMatch(raw);
  const key=s=>s.normalize('NFKC').trim().toLowerCase();
  const sides=draw.teams.map(t=>t.players.map(key));
  const actual=game.teams.map(t=>t.players.map(p=>key(p.name)));
  const size=sides[0].length;
  if(!size || sides.length!==2 || [...sides,...actual].some(t=>t.length!==size) ||
    [sides,actual].some(pair=>new Set(pair.flat()).size!==2*size || pair.flat().includes('')))return;
  const orders=[0,1].filter(first=>{
    let matches=0;
    for(const side of [0,1])for(const name of sides[side]){
      const index=side===0?first:1-first;
      if(actual[1-index].includes(name))return false;
      if(actual[index].includes(name))matches++;
    }
    return matches>=Math.ceil(2*size*0.75);
  });
  if(orders.length!==1)return;
  const first=orders[0];
  return {scores:[game.teams[first].score,game.teams[1-first].score],recordedAt:new Date(end).toISOString(),
    importSource:{provider:'leetify',id:game.id,matchId:game.matchId}};
}
function createCloud(env=process.env,request=fetch){
  if(!env.SUPABASE_URL && !env.SUPABASE_SECRET_KEY)return null;
  const url=env.SUPABASE_URL?.replace(/\/$/,'');
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !env.SUPABASE_SECRET_KEY)throw Error('Check Supabase bot configuration.');
  async function db(path,method='GET',body,representation=false){
    const key=env.SUPABASE_SECRET_KEY;
    const response=await request(url+'/rest/v1/'+path,{method,headers:{apikey:key,
      ...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json',
      Prefer:representation?'return=representation':path==='cs_logins'?'resolution=merge-duplicates,return=minimal':'return=minimal'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Custom games database request failed ('+response.status+').');
    if(method==='GET'||representation)return response.json();
  }
  async function login(user){
    const ticket=randomUUID();
    await db('cs_logins','POST',{discord_id:user,ticket,expires_at:new Date(Date.now()+600000).toISOString()});
    return 'Your Steam name and stats from previous recorded custom games will be public. Future guest entries stay untracked. Do not share this one-use link. [Sign in with Steam]('+url+'/functions/v1/steam?ticket='+ticket+') within 10 minutes, then choose Join with Steam or Wait with Steam again.';
  }
  async function saveProfile(p,name,url){
    const hash=avatarHash(url);
    const changes={};
    if(name!==p.display_name)changes.display_name=name;
    if(hash && hash!==p.avatar_hash)changes.avatar_hash=hash;
    if(Object.keys(changes).length)await db('cs_players?id=eq.'+p.id,'PATCH',changes);
    Object.assign(p,changes);
  }
  async function updateNames(players){
    if(!env.STEAM_WEB_API_KEY){
      for(const p of players){
        try{
          const {name,avatar}=await steamRegistrationProfile(p.steam_id,request);
          await saveProfile(p,name,avatar);
        }catch(error){
          if(players.length===1)throw error;
          console.warn('Steam profile refresh skipped for one player.');
        }
      }
      return;
    }
    const ids=players.map(p=>p.steam_id);
    const query=new URLSearchParams({key:env.STEAM_WEB_API_KEY,steamids:ids.join(',')});
    const res=await request('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?'+query,{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!res.ok)throw Error('Steam profile refresh failed.');
    const profiles=new Map((await res.json()).response.players.map(p=>[p.steamid,p]));
    for(const p of players){
      const steam=profiles.get(p.steam_id);
      const name=steam?.personaname?.trim();
      if(!name || name.length>40 || /[\r\n]/.test(name)){
        if(players.length===1)throw Error('Steam display name unavailable or invalid.');
        continue;
      }
      await saveProfile(p,name,steam.avatarmedium);
    }
  }
  async function refreshNames(){
    for(let offset=0;;offset+=100){
      const batch=await db('cs_players?select=id,steam_id,display_name,avatar_hash&order=id&limit=100&offset='+offset);
      if(batch.length)await updateNames(batch);
      if(batch.length<100)return;
    }
  }
  async function profile(user){
    const [p]=await db('cs_players?discord_id=eq.'+encodeURIComponent(user));
    if(!p)return null;
    await updateNames([p]);
    return p;
  }
  async function leetify(path){
    const res=await request('https://api-public.cs-prod.leetify.com/'+path,{headers:{_leetify_key:env.LEETIFY_API_KEY,Authorization:'Bearer '+env.LEETIFY_API_KEY},signal:AbortSignal.timeout(12000)});
    if(!res.ok)throw Object.assign(Error('Leetify request failed ('+res.status+').'),{status:res.status});
    return res.json();
  }
  let lastScan='';
  async function sync({read,write,lookup}){
    const file=await read('tournament.json'),data=file.data,s=data.customSession;
    const draw=data.savedDraws?.find(d=>d.leetifyMatchId && !d.result && !d.leetifyError);
    if(draw){
      const next=structuredClone(data);
      const dest=next.savedDraws.find(d=>d.revision===draw.revision);
      try{
        const id=leetifyMatchId(draw.leetifyMatchId);
        const used=[...(data.matches||[]),...(data.history||[]).flatMap(e=>e.tournament.matches),...data.savedDraws]
          .some(m=>m.result?.importSource?.id==='leetify:'+id);
        if(used || s?.leetifyMatchId===id)dest.leetifyError='Match already linked to another game.';
        else{
          const score=savedDrawScore(await leetify('v2/matches/'+id),draw,env.LEETIFY_CUSTOM_SOURCE);
          if(score){dest.result=score;delete dest.leetifyMatchId;}
          else dest.leetifyError='Could not verify the custom server, map, two-hour window or team lineups. Check the link and retry.';
        }
      }catch(error){
        dest.leetifyError=error.status?'Leetify returned HTTP '+error.status+'. Check the link or retry later.':'Match unavailable or incomplete. Check the link and retry.';
      }
      await write({'tournament.json':{sha:file.sha,data:next}},'Check Leetify score for saved draw');
      return;
    }
    if(!s || data.gameProvider==='faceit' || data.activeMatchId!==s.fixture)return;
    const state=resolveTournament(data),fixture=state.matches.find(m=>m.id===s.fixture);
    if(!fixture || fixture.result || fixture.skipped || fixture.map!==s.map)return;
    const roster=fixture.ids.map(id=>state.teams.get(id).players);
    if(JSON.stringify(roster.map(t=>t.map(p=>p.id)))!==JSON.stringify(s.slots))return;
    const ids=s.ids.flat().filter(id=>id!==null);
    if(!ids.length || !ids.every(id=>typeof id==='string' && /^[a-f0-9-]{36}$/.test(id)))return;
    const directory=await db('cs_players?select=id,steam_id&id=in.('+ids.join(',')+')');
    const teams=s.ids.map(team=>team.map(id=>id===null?null:directory.find(p=>p.id===id)));
    if(teams.length!==2 || teams.some((t,i)=>t.length!==roster[i].length || t.some((p,j)=>
      p===undefined || (p===null)!==!!roster[i][j].guest)))return;
    if(!/^[a-f0-9-]{36}$/.test(s.id))return;
    let [game]=await db('cs_games?session_id=eq.'+s.id);
    const stored=!!game;
    if(!game){
      const open=Date.parse(s.at);
      if(!(Date.now()>=open && (s.leetifyMatchId || Date.now()<open+24*hour)))return;
      if(s.leetifyError && s.leetifyMatchId)return;
      let start=open;
      const idsToCheck=new Set();
      if(s.leetifyMatchId)idsToCheck.add(leetifyMatchId(s.leetifyMatchId));
      else{
        // Poll all participants, slowing down for delayed reports after the playing window.
        const scan=s.id+':'+Math.floor((Date.now()-open)/(Date.now()-open>2*hour?600000:60000));
        if(lastScan===scan)return;
        lastScan=scan;
        if(lookup && data.discordEventId){
          try{
            const hints=await lookup(data.discordEventId,s);
            if(hints){
              start=hints.start;
              for(const id of hints.matches)idsToCheck.add(leetifyMatchId(id));
            }
          }catch{console.error('Discord match lookup unavailable. Continuing with player history.');}
        }
        for(const player of teams.flat().filter(Boolean)){
          try{
            const history=await leetify('v3/profile/matches?steam64_id='+player.steam_id);
            for(const h of history){
              const end=Date.parse(h.finished_at);
              if(end>start && end<=start+2*hour && mapKey(h.map_name)===mapKey(s.map) &&
                (!h.data_source || h.data_source===env.LEETIFY_CUSTOM_SOURCE))idsToCheck.add(leetifyMatchId(h.id));
            }
          }catch(error){if(![403,404].includes(error.status))throw error;}
        }
      }
      const found=[];
      let failure;
      for(const id of idsToCheck){
        if(data.savedDraws?.some(d=>d.result?.importSource?.matchId===id))continue;
        try{
          const raw=await leetify('v2/matches/'+id);
          if(raw.id!==id)continue;
          const row=candidate(raw,{...s,at:new Date(start).toISOString()},teams,env.LEETIFY_CUSTOM_SOURCE);
          if(row)found.push(row);
        }catch(error){
          if(s.leetifyMatchId){
            failure=error.status?'Leetify returned HTTP '+error.status+'. Check the link or retry later.':'Match unavailable or incomplete. Check the link and retry.';
          }else if(![403,404].includes(error.status))throw error;
        }
      }
      if(found.length!==1){
        if(s.leetifyMatchId){
          const next=structuredClone(data);
          next.customSession.leetifyError=failure || 'Could not verify the server, map, two-hour window or Steam roster. Check the match link.';
          await write({'tournament.json':{sha:file.sha,data:next}},'Report unmatched Leetify result');
        }
        return;
      }
      game=found[0];
    }
    if(game.map!==s.map || game.players.length!==ids.length || teams.some((t,i)=>t.some(p=>p && !game.players.some(r=>r.side===i && r.id===p.id))))return;
    const players={};
    teams.forEach((t,i)=>t.forEach((p,j)=>{
      if(!p)return;
      const {kills,deaths,assists}=game.players.find(r=>r.id===p.id);
      players[roster[i][j].id]={kills,deaths,assists};
    }));
    const result={recordedAt:game.finished_at,teams:fixture.ids,scores:game.scores,players,importSource:{provider:'leetify',id:'leetify:'+game.match_id,matchId:game.match_id,map:s.map}};
    // Provider lookups can outlast a cancellation or a roster change.
    if(!stored && (await read('tournament.json')).sha!==file.sha)return;
    if(game.scores[0]===game.scores[1] && !fixture.group){
      // The existing knockout UI needs a human tiebreak decision.
      if(!stored)await db('cs_games','POST',game);
      return;
    }
    const {next}=applyResult(data,s.fixture,result,resolveTournament);
    delete next.customSession;
    // A retry after a GitHub failure reuses the immutable archive row.
    if(!stored)await db('cs_games','POST',game);
    await write({'tournament.json':{sha:file.sha,data:next}},'Record verified custom game');
  }
  function startBackfill(){
    const path=require('node:path');
    const file=path.join(path.dirname(path.resolve(env.DATA_FILE||'./data/events.json')),'steam-history.json');
    const run=require('./backfill.cjs').worker({db,leetify,source:env.LEETIFY_CUSTOM_SOURCE,stats:archiveStats,file});
    const tick=()=>run().catch(()=>console.error('Steam history sync failed. Will retry.'));
    tick();
    return setInterval(tick,60000);
  }
  return {profile,login,sync,refreshNames,startBackfill};
}
module.exports={createCloud,candidate,archiveStats};
