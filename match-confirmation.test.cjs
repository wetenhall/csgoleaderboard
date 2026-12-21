const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {makeTournament,prepareUpcomingSingle,confirmSingle,applyResult}=require('./manager.js');
const {resolveTournament}=require('./app.js');
function single(){
  const players=Array.from({length:12},(_,i)=>({id:'p'+i,name:'Player '+i}));
  const data=makeTournament(players,6,{name:'Lobby'},undefined,0,['Nuke','Mirage'],2,'single');
  data.discordEventId='event';
  data.verifiedRoster=Object.fromEntries(players.map(p=>[p.name,randomUUID()]));
  return data;
}
test('publishing, remapping and reshuffling do not start tracking or duplicate played matches',()=>{
  const draw=single();
  prepareUpcomingSingle(draw);
  assert(!draw.customSession && !draw.activeMatchId);
  const active=confirmSingle(draw,resolveTournament);
  assert.ok(active.customSession);
  assert.throws(()=>confirmSingle(active,resolveTournament));
  const fixture=resolveTournament(active).matches[0];
  const result={teams:fixture.ids,scores:[13,7],players:{}};
  const played=applyResult(active,fixture.id,result,resolveTournament).next;
  assert.equal(played.history.length,1);
  assert.throws(()=>confirmSingle(played,resolveTournament));
  assert.throws(()=>prepareUpcomingSingle(played));
  const next=structuredClone(played);
  next.matches[0].result=null;
  for(const map of ['Nuke','Mirage','Nuke']){
    next.matches[0].map=map;
    const [a,b]=next.teams;
    [a.players[0],b.players[0]]=[b.players[0],a.players[0]];
    prepareUpcomingSingle(next);
    assert(!next.activeMatchId && !next.customSession && !next.autoHistoryId);
    assert.deepEqual(next.history,played.history);
  }
  const confirmed=confirmSingle(next,resolveTournament);
  assert.equal(confirmed.customSession.map,'Nuke');
  assert.deepEqual(confirmed.customSession.slots,fixture.ids.map(id=>next.teams.find(t=>t.id===id).players.map(p=>p.id)));
  assert.notEqual(confirmed.customSession.id,active.customSession.id);
  const second=applyResult(confirmed,fixture.id,result,resolveTournament).next;
  assert.equal(second.history.length,2);
  assert.deepEqual(second.history[0],played.history[0]);
  assert.equal(applyResult(second,fixture.id,{...result,scores:[13,9]},resolveTournament).next.history.length,2);
});
test('unconfirming does not change saved results and manual games do not start Leetify',()=>{
  const draw=single();
  const active=confirmSingle(draw,resolveTournament);
  prepareUpcomingSingle(active);
  assert.deepEqual(active,draw);
  delete draw.verifiedRoster;
  const manual=confirmSingle(draw,resolveTournament);
  assert.equal(manual.activeMatchId,draw.matches[0].id);
  assert.equal(manual.customSession,undefined);
});

test('publish retries a Discord connection update with the same new teams and fresh revision',async()=>{
  const {saveTournamentFile}=require('./manager.js');
  const base=confirmSingle(single(),resolveTournament);
  const latest=structuredClone(base);
  latest.customSession.discordConnectedAt=new Date(Date.parse(base.customSession.at)+90000).toISOString();
  latest.customSession.at=latest.customSession.discordConnectedAt;
  latest.serverAddress='example.com:27015';
  latest.serverRequiresPassword=true;
  const calls=[];
  const request=async(method,body)=>{
    calls.push([method,body]);
    if(method==='GET')return {sha:'new',data:latest};
    if(body.sha==='old')throw Object.assign(Error('changed'),{status:409});
    return {content:{sha:'published'}};
  };
  const body={content:'fresh draw',branch:'main',message:'Publish'};
  const args={base,sha:'old',body,readData:file=>file.data,replacingSingle:true,request};
  assert.equal((await saveTournamentFile(args)).content.sha,'published');
  assert.deepEqual(calls,[['PUT',{...body,sha:'old'}],['GET',undefined],['PUT',{...body,sha:'new'}]]);
  for(const mutate of [
    d=>d.matches[0].result={scores:[13,9]},d=>d.teams.reverse(),d=>d.history=[{}],
    d=>d.customSession.leetifyMatchId=randomUUID(),d=>d.customSession.finishedAt=new Date().toISOString(),
    d=>d.customSession.at='unexpected',d=>d.discordEventId='other'
  ]){
    const changed=structuredClone(latest);
    mutate(changed);
    calls.length=0;
    await assert.rejects(saveTournamentFile({...args,readData:()=>changed}),{status:409});
    assert.equal(calls.length,2);
  }
  calls.length=0;
  await assert.rejects(saveTournamentFile({...args,replacingSingle:false}),{status:409});
  assert.equal(calls.length,1);
});
