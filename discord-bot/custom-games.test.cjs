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
test('multiple guests can share null roster entries but a Steam identity cannot be duplicated',()=>{
  const {validateDiscordEvents}=require('../discord-events.js');
  const event={id:'cup',title:'Mixed',players:['One','Two','Three'],playerIds:{One:people[0].id,Two:null,Three:null}};
  const data={version:1,events:[event]};
  assert.doesNotThrow(()=>validateDiscordEvents(data));
  event.playerIds.Two=people[0].id;
  assert.throws(()=>validateDiscordEvents(data),/verified roster/);
});
test('guest slots never produce personal stats, even against a fully guest side',()=>{
  const mixed=[[null,people[1]],[null,null]];
  const row=candidate(match,session,mixed,'custom');
  assert.deepEqual(row.scores,[13,5]);
  assert.deepEqual(row.players.map(p=>p.id),[people[1].id]);
  assert.equal(candidate(match,session,[[null,null],[null,null]],'custom'),undefined);
  assert.equal(candidate(match,session,[[people[1],people[3]],[null,null]],'custom'),undefined);
});
test('unfinished draws keep each scored fixture together, without server secrets',()=>{
  const {applyResult,emptyTournament}=require('../manager.js');
  const {resolveTournament}=require('../app.js');
  let data=makeTournament(Array.from({length:8},(_,i)=>({id:'p'+i,name:'P'+i})),2,{name:'Cup'},undefined,0,['Nuke'],2,'knockout');
  data.serverPassword='test-only';
  for(const f of resolveTournament(data).matches.filter(m=>m.ids.every(Boolean)).slice(0,2)){
    data=applyResult(data,f.id,{teams:f.ids,scores:[13,10],players:{}},resolveTournament).next;
  }
  const saved=emptyTournament(data).history;
  assert.equal(saved.length,1);
  assert.equal(saved[0].partial,true);
  assert.equal(saved[0].tournament.matches.filter(m=>m.result).length,2);
  assert.equal(saved[0].tournament.serverPassword,undefined);
});
test('manual single 5v5 results archive without guest stats or guest career entries',()=>{
  const {applyResult,emptyTournament,playerTotals}=require('../manager.js');
  const {resolveTournament}=require('../app.js');
  const {archiveCup,careerRecords}=require('../extras.js');
  const data=makeTournament(Array.from({length:10},(_,i)=>({id:'p'+i,name:'Player '+i})),5,{name:'Lobby'},undefined,0,['Nuke'],2,'single');
  const guest=data.teams[0].players[0];
  guest.guest=true;
  const fixture=resolveTournament(data).matches[0];
  const {next}=applyResult(data,fixture.id,{teams:fixture.ids,scores:[13,11],players:{[guest.id]:{kills:10,deaths:2,assists:1}}},resolveTournament);
  assert.deepEqual(next.matches[0].result.players,{});
  assert.equal(next.history.length,1);
  assert.equal(next.history[0].partial,false);
  const corrected=applyResult(next,fixture.id,{teams:fixture.ids,scores:[13,10],players:{}},resolveTournament).next;
  assert.equal(corrected.history.length,1);
  assert.deepEqual(corrected.history[0].tournament.matches[0].result.scores,[13,10]);
  const undone=require('../manager.js').undoResultChange(corrected,resolveTournament);
  assert.deepEqual(undone.history[0].tournament.matches[0].result.scores,[13,11]);
  assert.equal(require('../manager.js').undoResultChange(undone,resolveTournament).history.length,0);
  const fresh=makeTournament(data.teams.flatMap(t=>t.players),5,next,undefined,0,['Nuke'],2,'single');
  const rematch=resolveTournament(fresh).matches[0];
  assert.equal(applyResult(fresh,rematch.id,{teams:rematch.ids,scores:[13,7],players:{}},resolveTournament).next.history.length,2);
  assert.equal(playerTotals(next).length,9);
  const {history}=archiveCup(next,resolveTournament,emptyTournament,'Standalone');
  assert.equal(history.length,1);
  assert.equal(history[0].tournament.format,'single');
  assert.equal(careerRecords(history,'squads',resolveTournament,playerTotals).length,9);
});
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
for(const direct of [false,true,'discord'])test('worker verifies '+(direct==='discord'?'Discord results':direct?'a linked match':'player history')+' and persists once across GitHub retries',async()=>{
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
      if(direct==='discord')return Response.json([]);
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
  if(direct==='discord'){
    data.discordEventId='event';
    io.lookup=async()=>({start:Date.parse(session.at)+1000,matches:[match.id]});
  }else if(direct)data.customSession.leetifyMatchId=match.id;
  await assert.rejects(cloud.sync(io),/conflict/);
  conflict=false;await cloud.sync(io);
  assert.equal(stored.length,1);
  assert.deepEqual(saved.matches[0].result.scores,[13,5]);
  assert.equal(saved.matches[0].result.players[roster[0].players[0].id].kills,15);
  assert.ok(!saved.customSession);
  assert.ok(!JSON.stringify(saved).includes(people[0].steam_id));
});

test('6v6 Discord singles track linked players once and sort every voice slot',()=>{
  const {trackPublishedSingle}=require('../manager.js');
  const {resolveTournament}=require('../app.js');
  const {voicePlan}=require('./game-night.cjs');
  const players=Array.from({length:12},(_,i)=>({id:'p'+i,name:'Player '+i,userId:String(i)}));
  const d=makeTournament(players,6,{name:'Lobby'},undefined,0,['Nuke'],2,'single');
  d.discordEventId='event';
  d.verifiedRoster={};
  for(const team of d.teams)for(const p of team.players){p.guest=true;d.verifiedRoster[p.name]=null;}
  assert.equal(trackPublishedSingle(d,resolveTournament),false);
  const player=d.teams[1].players[5];
  delete player.guest;
  d.verifiedRoster[player.name]=randomUUID();
  assert.equal(trackPublishedSingle({...d,gameProvider:'faceit'},resolveTournament),false);
  assert.equal(trackPublishedSingle(d,resolveTournament),true);
  assert.equal(trackPublishedSingle(d,resolveTournament),false);
  assert.deepEqual(d.customSession.ids.flat().filter(Boolean),[d.verifiedRoster[player.name]]);
  const plan=voicePlan(d,{id:'event',players});
  assert.deepEqual(plan.map(t=>t.members.length),[6,6]);
  assert.equal(new Set(plan.flatMap(t=>t.members)).size,12);
});

test('one linked history supplies Mirage 6v6 scores and seven Players & Games profiles',async()=>{
  const {trackPublishedSingle}=require('../manager.js');
  const {resolveTournament}=require('../app.js');
  const roster=Array.from({length:12},(_,i)=>({id:'p'+i,name:'Player '+i}));
  const data=makeTournament(roster,6,{name:'Mixed'},undefined,0,['Mirage'],2,'single');
  data.discordEventId='mixed';
  data.verifiedRoster={};
  const directory=[],stats=[],games=[];
  for(const [side,team] of data.teams.entries())for(const [slot,p] of team.players.entries()){
    const steam_id=String(76561198000000000n+BigInt(stats.length));
    const id=randomUUID();
    if(slot<(side?5:2)){directory.push({id,steam_id});data.verifiedRoster[p.name]=id;}
    else {p.guest=true;data.verifiedRoster[p.name]=null;}
    stats.push({...match.stats[0],steam64_id:steam_id,initial_team_number:side?1:2,total_kills:slot+1});
  }
  assert.ok(trackPublishedSingle(data,resolveTournament,session.at));
  const raw={...match,map_name:'de_mirage',stats};
  const cloud=createCloud({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test',LEETIFY_CUSTOM_SOURCE:'custom',LEETIFY_API_KEY:'fake'},async(url,opt)=>{
    if(url.includes('cs_players'))return Response.json(directory);
    if(url.includes('cs_games')){
      if(opt.method==='GET')return Response.json([]);
      games.push(JSON.parse(opt.body));return new Response(null,{status:201});
    }
    if(url.includes('profile/matches'))return Response.json(url.includes(directory[6].steam_id)?[raw]:[]);
    if(url.includes('v2/matches'))return Response.json(raw);
    throw Error('unexpected request');
  });
  let saved;
  await cloud.sync({read:async()=>({data,sha:'test'}),write:async files=>{saved=files['tournament.json'].data;}});
  const result=saved.matches[0].result;
  assert.deepEqual(result.scores,result.teams.map(id=>id===data.teams[0].id?13:5));
  assert.equal(games.length,1);
  assert.equal(games[0].players.length,7);
  const archive={players:Object.fromEntries(directory.map(p=>[p.id,p.id])),games};
  assert.equal(customTotals(archive).length,7);
  for(const p of directory){
    const row=stats.find(s=>s.steam64_id===p.steam_id);
    assert.equal(customProfile(archive,p.id).maps[0].kills,row.total_kills);
  }
});

test('Discord lookup retains only time and match IDs from current participants',()=>{
  const {signals}=require('./discord-lookup.cjs');
  const at=Date.parse(session.at),post={author:{id:'player'},timestamp:iso(-10000)};
  const link='https://leetify.com/app/match-details/'+match.id+'/your-match';
  const posts=[{...post,content:'<@123> connect 192.0.2.1:27015; password example'},
    {...post,content:link+' '+link},
    {...post,author:{id:'other'},content:link.replace(match.id,randomUUID())},
    {...post,timestamp:iso(-3600000),content:link.replace(match.id,randomUUID())}];
  assert.deepEqual(signals(posts,{players:[{userId:'player'}]},at),{start:Date.parse(post.timestamp),matches:[match.id]});
});

test('only official Leetify posts supply bot links, including embeds and buttons',()=>{
  const {signals}=require('./discord-lookup.cjs');
  const author={bot:true,id:'852488592017588255'},timestamp=iso(-5000);
  const url=id=>'https://leetify.com/app/match-details/'+id;
  const ids=[randomUUID(),randomUUID(),randomUUID()];
  const report={author,timestamp,content:'connect 192.0.2.1:27015; password example',
    embeds:[{url:url(ids[0]),description:'[Report]('+url(ids[1])+')'}],
    components:[{components:[{url:url(ids[2])+'/your-match'}]}]};
  const fake={...report,author:{bot:true,id:'other'},content:url(randomUUID())};
  const start=Date.parse(session.at);
  assert.deepEqual(signals([fake],{players:[]},start),{start,matches:[]});
  assert.deepEqual(signals([report],{players:[]},start),{start,matches:ids});
});
test('saved draw links verify rosters, orient the score and store no individual results',async()=>{
  const raw={...match,stats:match.stats.map((p,i)=>({...p,name:'P'+i}))};
  const draw={revision:'abc',at:session.at,map:'Nuke',teams:[{players:['P0','p1']},{players:['P2','guest']}],leetifyMatchId:match.id};
  async function run(d,body=raw,status=200){
    const data={savedDraws:[d]};
    let saved,requests=0;
    const cloud=createCloud({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'test',LEETIFY_CUSTOM_SOURCE:'custom'},async url=>{
      requests++;
      assert.ok(url.endsWith('/v2/matches/'+match.id));
      return new Response(JSON.stringify(body),{status});
    });
    const sync=()=>cloud.sync({read:async()=>({data:saved||data,sha:'before'}),write:async files=>{saved=files['tournament.json'].data;}});
    await sync();await sync();
    assert.equal(requests,1);
    return saved.savedDraws[0];
  }
  const success=await run(draw);
  assert.deepEqual(success.result.scores,[13,5]);
  assert.equal(success.result.players,undefined);
  assert.equal(success.leetifyMatchId,undefined);
  for(const invalid of [{...draw,map:'Italy'},{...draw,teams:[{players:['P0','P2']},{players:['P1','guest']}]},
    {...draw,teams:[{players:['P0','other']},{players:['P2','guest']}]},{...draw,at:iso(-4*3600000)}]){
    assert.ok((await run(invalid)).leetifyError);
  }
  assert.match((await run(draw,{},429)).leetifyError,/429/);
});

test('Steam history uses private IDs, resolves reversed sides and rejects mismatches',()=>{
  const {additions}=require('./backfill.cjs'),{archiveStats}=require('./custom-games.cjs');
  const stored={...game,players:[game.players[0]]};
  const directory=people.map(p=>({...p,pending:true}));
  const recover=raw=>additions(stored,raw,directory,'custom',archiveStats);
  const rows=recover(match);
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(x=>x.side),[0,1,1]);
  assert.ok(rows.every(x=>x.backfilled&&!('steam_id' in x)&&!('name' in x)));
  assert.throws(()=>recover({...match,map_name:'de_cache'}));
  assert.throws(()=>recover({...match,id:randomUUID()}));
  assert.throws(()=>recover({...match,data_source:'faceit'}));
  assert.throws(()=>recover({...match,team_scores:match.team_scores.map(x=>({...x,score:7}))}));
  assert.deepEqual(additions(stored,match,[{...people[0],steam_id:'76561199999999999',id:'unknown',pending:true}],'custom',archiveStats),[]);
});

test('first Steam registration resumes after rate limits and skips later guest matches',async t=>{
  const fs=require('node:fs'),path=require('node:path');
  const file=path.join(require('node:os').tmpdir(),randomUUID()+'.json');
  t.after(()=>{if(fs.existsSync(file))fs.unlinkSync(file);});
  const {worker}=require('./backfill.cjs'),{archiveStats}=require('./custom-games.cjs');
  let time=0,calls=0,updates=0;
  const directory=[people[0]],stored={...game,players:[game.players[0]]},games=[stored];
  const make=()=>worker({file,source:'custom',now:()=>time,stats:archiveStats,
    db:async(url,method,body,returning)=>{
      if(url.startsWith('cs_players?'))return structuredClone(directory);
      if(!method)return structuredClone(games);
      assert.equal(method,'PATCH');
      assert.equal(returning,true);
      assert.ok(url.includes('players=eq.'+encodeURIComponent(JSON.stringify(stored.players))));
      updates++;stored.players=body.players;return [{match_id:stored.match_id}];
    },
    leetify:async url=>{
      assert.equal(url,'v2/matches/'+match.id);
      if(++calls===1)throw Object.assign(Error(),{status:429});
      return match;
    }});
  const run=make();
  await run();
  directory.push(people[2]);
  await run();await run();
  assert.equal(calls,1);
  time=310000;
  await run();
  assert.equal(updates,1);
  assert.deepEqual(stored.players.map(x=>x.id),[people[0].id,people[2].id]);
  games.push({...game,match_id:randomUUID(),players:[]});
  await make()();
  assert.equal(calls,2);
  assert.equal(updates,1);
  assert.ok(!fs.readFileSync(file,'utf8').includes(people[2].steam_id));
});
