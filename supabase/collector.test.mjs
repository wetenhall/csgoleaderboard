import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeTournament,openTracking,storeTracking} from '../manager.js';
const {handler,collect}=await import(process.env.COLLECTOR_TEST_BUNDLE||'./functions/collect-results/index.mjs');
const env={url:'https://example.supabase.co',service:'service',github:'test',leetify:'test'};
test('no public access or credential response',async()=>{
  const res=await handler(new Request('https://example.com',{method:'POST'}),env,()=>assert.fail());
  assert.equal(res.status,403);
  const wrong=await handler(new Request('https://example.com',{method:'POST',headers:{'x-collector-ticket':crypto.randomUUID()}}),env,async()=>Response.json(null));
  assert.equal(wrong.status,403);
});
for(const mode of ['automatic','link','changed','hidden','guest','conflict'])test('cloud collection '+mode,async()=>{
  const t=makeTournament(Array.from({length:12},(_,i)=>({id:'p'+i,name:'Player '+i})),6,{name:'Test'},undefined,0,['Nuke'],2,'single');
  const players=Array.from({length:12},(_,i)=>({id:crypto.randomUUID(),steam_id:String(76561198000000000n+BigInt(i))}));
  const teams=t.matches[0].sources.map(s=>t.teams.find(x=>x.id===s.team));
  const now=Date.now(),id=crypto.randomUUID();
  const game={id,data_source:'leetify_match',map_name:'de_nuke',finished_at:new Date(now-1000).toISOString(),
    team_scores:[{team_number:2,score:7},{team_number:3,score:13}],
    stats:players.map((p,i)=>({steam64_id:p.steam_id,name:'alias '+i,total_kills:10+i,total_assists:2,total_deaths:7,initial_team_number:i<6?3:2}))};
  t.activeMatchId=t.matches[0].id;
  const ids=teams.map((team,i)=>team.players.map((p,j)=>{
    if(i*6+j>=7){p.guest=true;return null;}
    return players[i*6+j].id;
  }));
  t.customSession={id:crypto.randomUUID(),at:new Date(now-3600000).toISOString(),fixture:t.activeMatchId,map:'Nuke',ids,slots:teams.map(x=>x.players.map(p=>p.id))};
  if(mode==='link')t.customSession.leetifyMatchId=id;
  if(mode==='hidden')t.matches[0].hiddenFromTimeline=true;
  const published=storeTracking(t);
  assert(!published.customSession);
  assert.deepEqual(openTracking(structuredClone(published)),t);
  let reads=0,stored=[],writes=0,scans=0;
  async function request(url,opts){
    if(url.includes('api.github.com')){
      if(opts.method==='GET'){
        reads++;
        return Response.json({sha:mode==='changed'&&reads>1?'new':'original',content:Buffer.from(JSON.stringify(published)).toString('base64')});
      }
      if(mode==='conflict'&&!writes++)return new Response(null,{status:409});
      const update=JSON.parse(opts.body);
      assert.equal(update.sha,'original');
      const next=JSON.parse(Buffer.from(update.content,'base64').toString());
      assert(!next.customSession&&!next.cloudSession);
      assert.deepEqual(next.matches[0].result.scores,[13,7]);
      assert.equal(Object.keys(next.matches[0].result.players).length,7);
      assert.equal(next.history.length,1);
      assert(!JSON.stringify(next).includes(players[0].steam_id));
      return Response.json({});
    }
    if(url.includes('/cs_players?'))return Response.json(players.slice(0,7));
    if(url.includes('/cs_games?'))return Response.json(stored);
    if(url.endsWith('/cs_games')){stored.push(JSON.parse(opts.body));return new Response(null,{status:201});}
    if(url.includes('profile/matches')){scans++;return Response.json([game]);}
    if(url.includes('v2/matches/'))return Response.json(game);
    assert.fail('unexpected destination');
  }
  if(mode==='conflict')await assert.rejects(collect(env,request,now),{status:409});
  const out=await collect(env,request,now);
  if(mode==='hidden'||mode==='changed'){assert.equal(stored.length,0);return;}
  assert.equal(out,'published');
  assert.equal(stored.length,1);
  assert.equal(stored[0].players.length,7);
  assert.equal(scans,mode==='link'?0:7);
});
