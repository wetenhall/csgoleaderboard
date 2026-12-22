import {retainPending} from './functions/dashboard/index.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeTournament,openTracking,storeTracking} from '../manager.js';
const {handler,collect,pollDue}=await import(process.env.COLLECTOR_TEST_BUNDLE||'./functions/collect-results/index.mjs');
const env={url:'https://example.supabase.co',service:'service',github:'test',leetify:'test'};
test('no public access or credential response',async()=>{
  const res=await handler(new Request('https://example.com',{method:'POST'}),env,()=>assert.fail());
  assert.equal(res.status,403);
  const wrong=await handler(new Request('https://example.com',{method:'POST',headers:{'x-collector-ticket':crypto.randomUUID()}}),env,async()=>Response.json(null));
  assert.equal(wrong.status,403);
});
for(const mode of ['automatic','link','changed','hidden','guest','conflict','rollover'])test('cloud collection '+mode,async()=>{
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
  t.customSession.finishedAt=new Date(now-60000).toISOString();
  if(mode==='link')t.customSession.leetifyMatchId=id;
  if(mode==='hidden')t.matches[0].hiddenFromTimeline=true;
  const published=storeTracking(t);
  assert(!published.customSession);
  assert.deepEqual(openTracking(structuredClone(published)),t);
  if(mode==='rollover'){
    const ancient=structuredClone(published);
    ancient.name='Ancient';
    ancient.matches[0].map='Ancient';
    ancient.cloudSession={...ancient.cloudSession,id:crypto.randomUUID(),map:'Ancient',at:new Date(now).toISOString()};
    delete ancient.cloudSession.finishedAt;
    retainPending(published,ancient,'Publish new player draw and tournament groups');
    Object.assign(published,ancient);
  }
  let reads=0,stored=[],writes=0,scans=0;
  let queued=null;
  async function request(url,opts){
    if(url.endsWith('/rpc/cs_match_poll')){
      const {match_key:found}=JSON.parse(opts.body);
      const candidate=queued;
      queued=found;
      return Response.json(found?null:{player:0,candidate});
    }
    if(url.includes('api.github.com')){
      if(opts.method==='GET'){
        reads++;
        return Response.json({sha:mode==='changed'&&reads>1?'new':'original',content:Buffer.from(JSON.stringify(published)).toString('base64')});
      }
      if(mode==='conflict'&&!writes++)return new Response(null,{status:409});
      const update=JSON.parse(opts.body);
      assert.equal(update.sha,'original');
      const next=JSON.parse(Buffer.from(update.content,'base64').toString());
      if(mode==='rollover'){
        assert.deepEqual(next.matches,published.matches);
        assert.deepEqual(next.cloudSession,published.cloudSession);
        assert.equal(next.pendingGames.length,0);
        assert.equal(next.history.length,1);
        assert.equal(next.history[0].id,t.customSession.id);
        const old=next.history[0].tournament.matches[0];
        assert.equal(old.map,'Nuke');
        assert.deepEqual(old.result.scores,[13,7]);
        assert.equal(Object.keys(old.result.players).length,7);
        return Response.json({});
      }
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
  if(!['link','hidden'].includes(mode)){
    assert.equal(await collect(env,request,now),'scanned');
    assert.equal(scans,1);
    assert.equal(queued,id);
    assert.equal(stored.length,0);
    reads=0;
  }
  if(mode==='conflict')await assert.rejects(collect(env,request,now+60000),{status:409});
  const out=await collect(env,request,now+(mode==='conflict'?120000:60000));
  if(mode==='hidden'||mode==='changed'){assert.equal(stored.length,0);return;}
  assert.equal(out,'published');
  assert.equal(stored.length,1);
  assert.equal(stored[0].players.length,7);
  assert.equal(scans,mode==='link'?0:1);
});

test('automatic scan slots follow confirmation and finish independently',()=>{
  const start=Date.parse('2026-12-18T12:00:00Z');
  const s={at:new Date(start).toISOString()};
  const due=i=>pollDue(s,start+i*60000);
  const range=(a,b)=>Array.from({length:b-a},(_,i)=>a+i).filter(due);
  assert.deepEqual(range(0,81),[70,75,80]);
  assert.equal(due(1440),false);
  s.finishedAt=new Date(start+80*60000+12000).toISOString();
  assert.equal(due(80),false);
  assert.equal(range(81,101).length,20);
  assert.deepEqual(range(101,250),Array.from({length:40},(_,i)=>103+i*3));
});
test('admin countdown matches the next collector slot at every minute boundary',async()=>{
  const {nextLeetifyCheck,checkClock}=await import('../game-night.js');
  const base=Date.parse('2026-12-18T12:00:00Z');
  const s={at:new Date(base+12345).toISOString()};
  for(const finished of [false,true]){
    if(finished)s.finishedAt=new Date(base+80*60000+12345).toISOString();
    let next=null;
    for(let i=1450;i>=0;i--){
      const now=base+i*60000;
      assert.equal(nextLeetifyCheck(s,now),next);
      if(pollDue(s,now))next=now;
      assert.equal(nextLeetifyCheck(s,now-1),next);
    }
  }
  s.leetifyMatchId='linked';
  assert.equal(nextLeetifyCheck(s,base+1),base+60000);
  s.leetifyError='invalid';
  assert.equal(nextLeetifyCheck(s,base),null);
  assert.equal(checkClock(70*60000),'01:10:00');
  assert.equal(checkClock(59001),'01:00');
  assert.equal(checkClock(1),'00:01');
});
