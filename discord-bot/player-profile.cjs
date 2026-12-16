const base='https://api-public.cs-prod.leetify.com';
async function json(url,headers={},request=fetch){
  const response=await request(url,{headers,signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error(response.status===404?'No public record found for this player.':'Provider lookup failed ('+response.status+'). Try again later.');
  return response.json();
}
async function steamId(input,env=process.env,request=fetch){
  const value=input.trim();
  const numeric=/^(?:https?:\/\/(?:www\.)?steamcommunity\.com\/profiles\/)?(\d{17})\/?(?:[?#].*)?$/i.exec(value);
  if(numeric && BigInt(numeric[1])>76561197960265728n && BigInt(numeric[1])<=76561202255233023n)return numeric[1];
  const vanity=/^https?:\/\/(?:www\.)?steamcommunity\.com\/id\/([\w-]+)\/?(?:[?#].*)?$/i.exec(value);
  if(!vanity)throw Error('Paste your SteamID64 or a Steam Community profile link, such as https://steamcommunity.com/id/your-name/.');
  if(!env.STEAM_WEB_API_KEY){
    const profile=await request('https://steamcommunity.com/id/'+vanity[1]+'/?xml=1',{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!profile.ok)throw Error('Steam Community is unavailable. Try again or paste your SteamID64.');
    const xml=await profile.text();
    const id=/^\s*(?:<\?xml[^?]*\?>\s*)?<profile>\s*<steamID64>(\d{17})<\/steamID64>/.exec(xml)?.[1];
    if(!id)throw Error('Steam could not find that custom profile. Check the link or paste your SteamID64.');
    return id;
  }
  const query=new URLSearchParams({key:env.STEAM_WEB_API_KEY,vanityurl:vanity[1]});
  const {response}=await json('https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?'+query,{},request);
  if(response?.success!==1 || !/^\d{17}$/.test(response.steamid))throw Error('Steam could not resolve that profile.');
  return response.steamid;
}
function scoreboard(match,id){
  const mine=match.stats.find(p=>p.steam64_id===id)?.initial_team_number;
  const number=(value,digits=0)=>Number.isFinite(value)?value.toFixed(digits):'–';
  const teams=[...match.team_scores].sort((a,b)=>Number(b.team_number===mine)-Number(a.team_number===mine));
  return teams.map(team=>{
    const players=match.stats.filter(p=>p.initial_team_number===team.team_number);
    const other=teams.find(t=>t.team_number!==team.team_number);
    const outcome=team.score===other.score?'Draw':team.score>other.score?'Win':'Loss';
    const label=mine==null?'Team '+team.team_number:team.team_number===mine?'Your team':'Enemy team';
    const rows=[['Player','K','A','D','K/D','ADR','2K','3K','4K','5K','Rating']];
    for(const p of players){
      const name=String(p.name||'Unknown').replace(/[\x00-\x1f\x7f`\u2028\u2029]/g,' ').slice(0,18);
      rows.push([name,number(p.total_kills),number(p.total_assists),number(p.total_deaths),number(p.kd_ratio,2),number(p.dpr),
        ...[p.multi2k,p.multi3k,p.multi4k,p.multi5k].map(v=>number(v)),Number.isFinite(p.leetify_rating)?(p.leetify_rating>0?'+':'')+(100*p.leetify_rating).toFixed(2):'–']);
    }
    const widths=rows[0].map((_,i)=>Math.max(...rows.map(row=>row[i].length)));
    const table=rows.map(row=>row.map((v,i)=>i?v.padStart(widths[i]):v.padEnd(widths[i])).join(' ')).join('\n');
    return '**'+label+' · '+outcome+' · '+team.score+'–'+other.score+'**\n```\n'+table+'\n```';
  }).join('\n');
}
async function lastGame(id,provider,env=process.env,request=fetch){
  if(provider==='faceit'){
    if(!env.FACEIT_API_KEY)throw Error('FACEIT lookup requires FACEIT_API_KEY on the bot.');
    const get=path=>json('https://open.faceit.com/data/v4/'+path,{Authorization:'Bearer '+env.FACEIT_API_KEY},request);
    const player=await get('players?game=cs2&game_player_id='+id);
    const history=await get('players/'+encodeURIComponent(player.player_id)+'/history?game=cs2&limit=20');
    const game=history.items?.filter(g=>g.finished_at && g.results?.score).sort((a,b)=>b.finished_at-a.finished_at)[0];
    if(!game)throw Error('No completed FACEIT CS2 game found.');
    return 'Latest FACEIT game · <t:'+game.finished_at+':f> · '+game.results.score.faction1+'–'+game.results.score.faction2+'\nhttps://www.faceit.com/en/cs2/room/'+encodeURIComponent(game.match_id);
  }
  const headers=env.LEETIFY_API_KEY?{_leetify_key:env.LEETIFY_API_KEY}:{};
  const history=await json(base+'/v3/profile/matches?steam64_id='+id,headers,request);
  const game=history.filter(g=>Number.isFinite(Date.parse(g.finished_at))).sort((a,b)=>Date.parse(b.finished_at)-Date.parse(a.finished_at))[0];
  if(!game)throw Error('Leetify has no completed match available for this profile.');
  const map=String(game.map_name||'Unknown map').replace(/^(de|cs|ar)_/i,'').toUpperCase();
  function caption(won,lost){
    if(!Number.isInteger(won)||!Number.isInteger(lost))return map;
    return (won===lost?'Draw':won>lost?'Win':'Loss')+' - '+map+' - '+won+'–'+lost;
  }
  try{
    const details=await json('https://api.leetify.com/api/games/'+encodeURIComponent(game.id),{},request);
    const attachment=require('./scoreboard-image.cjs').renderScoreboard(details,id);
    const player=details.playerStats.find(p=>p.steam64Id===id);
    const content=caption(player?.ctRoundsWon+player?.tRoundsWon,player?.ctRoundsLost+player?.tRoundsLost);
    return {content,files:[{attachment,name:'scoreboard.png',description:'Player statistics for both teams, including KAST, multi-kills and ratings.'}]};
  }catch{/* Fall back to the public API text scoreboard. */}
  try{
    const match=await json(base+'/v2/matches/'+encodeURIComponent(game.id),headers,request);
    if(match.team_scores?.length===2 && match.stats?.length){
      const player=match.stats.find(p=>p.steam64_id===id);
      const message=caption(player?.rounds_won,player?.rounds_lost)+'\n'+scoreboard(match,id);
      if(message.length<=2000)return message;
    }
  }catch{/* Keep the match link available when detail retrieval fails. */}
  return map+' · Scoreboard unavailable. <https://leetify.com/app/match-details/'+encodeURIComponent(game.id)+'/details-general>';
}
module.exports={steamId,lastGame};
async function steamRegistrationProfile(id,request=fetch){
  if(!/^\d{17}$/.test(id))throw Error('Link your Steam profile again with /cssteam.');
  const response=await request('https://steamcommunity.com/profiles/'+id+'/?xml=1',{signal:AbortSignal.timeout(10000)});
  const xml=response.ok?await response.text():'';
  const match=/<steamID>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/steamID>/.exec(xml);
  const name=match?.[1].replace(/[\r\n\t]+/g,' ').trim();
  if(!name || name.length>40)throw Error('Could not read a Steam display name of 1–40 characters. Check the linked Steam profile and try again.');
  const avatar=/<avatarMedium>\s*<!\[CDATA\[(https:\/\/[^<\]]+)\]\]>\s*<\/avatarMedium>/.exec(xml)?.[1];
  return {name,avatar};
}
async function steamRegistrationName(id,request=fetch){
  return (await steamRegistrationProfile(id,request)).name;
}
module.exports.steamRegistrationProfile=steamRegistrationProfile;
module.exports.steamRegistrationName=steamRegistrationName;
