const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {makeTournament}=require('../manager.js');
const {createCloud,candidate}=require('./custom-games.cjs');
const {customTotals,customProfile}=require('../custom-archive.js');
test('newest published Discord events first with newest insertion breaking ties',()=>{
  const {newestDiscordEvents}=require('../discord-events.js');
  const events=[{id:1},{id:2,publishedAt:'2026-12-10T12:00:00Z'},{id:3,publishedAt:'2026-12-09T12:00:00Z'},{id:4,publishedAt:'2026-12-10T12:00:00Z'}];
  assert.deepEqual(newestDiscordEvents(events).map(e=>e.id),[4,2,3,1]);
  assert.equal(events[0].id,1);
});
test('private Steam login issues a new short-lived ticket without exposing the Discord ID or secret',async()=>{
  let row;
  const cloud=createCloud({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test'},async(url,opt)=>{
    assert.equal(opt.headers.apikey,'sb_secret_test');
    row=JSON.parse(opt.body);
    return new Response(null,{status:201});
  });
  const link=await cloud.login('discord-user');
  assert.equal(row.discord_id,'discord-user');
  assert.ok(Date.parse(row.expires_at)>Date.now() && Date.parse(row.expires_at)<=Date.now()+600000);
  assert.ok(link.includes(row.ticket) && !link.includes('discord-user') && !link.includes('sb_secret'));
  const old=row.ticket;
  await cloud.login('discord-user');
  assert.notEqual(row.ticket,old);
});
const now=Date.now();
const iso=offset=>new Date(now+offset).toISOString();
const people=Array.from({length:4},(_,i)=>({id:randomUUID(),steam_id:String(76561198000000000n+BigInt(i))}));
const teams=[people.slice(0,2),people.slice(2)];
const session={id:randomUUID(),at:iso(-1800000),map:'Nuke',ids:teams.map(t=>t.map(p=>p.id))};
const match={id:randomUUID(),map_name:'de_nuke',started_at:iso(-1700000),finished_at:iso(-5000),data_source:'custom',
  team_scores:[{team_number:1,score:5},{team_number:2,score:13}],
  stats:people.map((p,i)=>({name:'in-game alias',steam64_id:p.steam_id,initial_team_number:i<2?2:1,total_kills:15-i,total_assists:i,total_deaths:10}))};
const game=candidate(match,session,teams,'custom');
test('per-game averages preserve zeroes, skip absent values and use only public stats',()=>{
  const {customAverages,customProfile,formatCustomStat}=require('../custom-archive.js');
  const raw=structuredClone(match);
  Object.assign(raw.stats[0],{dpr:73.04,multi2k:2,multi3k:0,multi4k:1,multi5k:0,leetify_rating:-0.0519,kd_ratio:1.5});
  const first=candidate(raw,session,teams,'custom');
  Object.assign(raw.stats[0],{dpr:90,multi2k:0,leetify_rating:0.01,kd_ratio:0.5});
  const second=candidate(raw,session,teams,'custom');
  const games=customProfile({games:[first,second,game]},people[0].id).games;
  const avg=Object.fromEntries(customAverages(games).map(m=>[m.key,m]));
  assert.equal(avg.adr.count,2);
  assert.equal(formatCustomStat('adr',avg.adr.value,true),'81.52');
  assert.equal(avg.multi2k.value,1);
  assert.equal(avg.multi5k.value,0);
  assert.equal(avg.kast.value,null);
  assert.equal(formatCustomStat('leetify',avg.leetify.value),'-2.10');
  assert.equal(formatCustomStat('leetify',0.015),'+1.50');
  assert.equal(formatCustomStat('hltv',null),'—');
  assert.ok(!JSON.stringify(first).includes('steam64_id'));
});
test('exact identities resolve reversed sides and archive no Steam identifiers',()=>{
  assert.deepEqual(game.scores,[13,5]);
  assert.ok(candidate({...match,started_at:undefined},session,teams,'custom'));
  assert.equal(candidate({...match,data_source:'matchmaking'},session,teams,'matchmaking'),undefined);
  assert.equal(candidate(match,{...session,at:iso(-3*3600000)},teams,'custom'),undefined);
  assert.ok(!JSON.stringify(game).includes(people[0].steam_id));
  assert.equal(game.players[0].kills,15);
});
test('exclude other providers, unknown times, wrong maps, stale matches, substitutes and reshuffles',()=>{
  for(const change of [{data_source:'matchmaking'},{map_name:'de_dust2'},{finished_at:null},{started_at:iso(-1900000)},
    {stats:match.stats.slice(1)},{stats:match.stats.map((p,i)=>i?p:{...p,steam64_id:'other'})},
    {stats:match.stats.map((p,i)=>i?p:{...p,initial_team_number:1})}]){
    assert.equal(candidate({...match,...change},session,teams,'custom'),undefined);
  }
});
test('profile follows UUID through name changes, including empty records',()=>{
  const id=people[0].id;
  const data={players:{[id]:'Renamed',empty:'New'},games:[game,{...game,scores:[4,13]}]};
  const [row]=customTotals(data);
  assert.equal(row.name,'Renamed');assert.equal(row.games,2);assert.equal(row.wins,1);
  assert.equal(customProfile(data,id).maps[0].kills,30);
  assert.deepEqual(customProfile(data,'empty'),{games:[],maps:[]});
  assert.equal(customProfile(data,people[3].id).games[0].outcome,'Loss');
});
for(const direct of [false,true])test('worker verifies '+(direct?'a linked match':'player history')+' and persists once across GitHub retries',async()=>{
  const data=makeTournament(people.map((p,i)=>({id:'p'+i,name:'Player '+i})),2,{name:'Test'},undefined,0,['Nuke'],2,'single');
  const fixture=data.matches[0].id;
  let stored=[],calls=0,saved,conflict=true;
  const cloud=createCloud({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test',LEETIFY_CUSTOM_SOURCE:'custom',LEETIFY_API_KEY:'fake'},async(url,opt)=>{
    calls++;
    if(url.includes('cs_players'))return Response.json(people);
    if(url.includes('cs_games')){
      if(opt.method==='GET')return Response.json(stored);
      stored.push(JSON.parse(opt.body));return new Response(null,{status:201});
    }
    if(url.includes('profile/matches')){
      assert.equal(direct,false);
      return Response.json([match]);
    }
    if(url.includes('v2/matches'))return Response.json(match);
    throw Error('unexpected request');
  });
  const io={read:async()=>({data,sha:'abc'}),write:async files=>{
    if(conflict)throw Error('conflict');
    saved=files['tournament.json'].data;
  }};
  await cloud.sync(io);assert.equal(calls,0);
  const roster=data.matches[0].sources.map(s=>data.teams.find(t=>t.id===s.team));
  data.activeMatchId=fixture;data.customSession={...session,fixture,slots:roster.map(t=>t.players.map(p=>p.id))};
  if(direct)data.customSession.leetifyMatchId=match.id;
  await assert.rejects(cloud.sync(io),/conflict/);
  conflict=false;await cloud.sync(io);
  assert.equal(stored.length,1);
  assert.deepEqual(saved.matches[0].result.scores,[13,5]);
  assert.equal(saved.matches[0].result.players[roster[0].players[0].id].kills,15);
  assert.ok(!saved.customSession);
  assert.ok(!JSON.stringify(saved).includes(people[0].steam_id));
});
