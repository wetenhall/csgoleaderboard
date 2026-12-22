import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboard,retainPending} from './functions/dashboard/index.mjs';

test('admin proxy requires a live admin and limits GitHub writes',async()=>{
  let admin=false,active=false,writes=0;
  const jwt='a.'+Buffer.from(JSON.stringify({sub:'u',session_id:'s'})).toString('base64url')+'.b';
  async function mock(url,opts){
    if(url.endsWith('/user'))return Response.json({id:'u',app_metadata:{leaderboard_admin:admin}});
    if(url.endsWith('/cs_admin_publisher'))return Response.json(active?'private-test-value':null);
    if(url.endsWith('tournament.json?ref=main'))return Response.json({sha:'a'.repeat(40),content:Buffer.from('{}').toString('base64')});
    assert.equal(url,'https://api.github.com/repos/wetenhall/csgoleaderboard/contents/tournament.json');
    assert.equal(opts.headers.Authorization,'Bearer private-test-value');
    writes++;
    return Response.json({content:{sha:'new'},extra:'private-test-value'});
  }
  function put(file='tournament.json',branch='main'){
    return dashboard(new Request('https://example.org/dashboard/'+file,{method:'PUT',headers:{Authorization:'Bearer '+jwt},
      body:JSON.stringify({sha:'a'.repeat(40),content:Buffer.from('{"matches":[]}').toString('base64'),message:'Test',branch})}),
      {url:'https://example.org',key:'mock'},mock);
  }
  assert.equal((await put()).status,401);
  admin=true;
  assert.equal((await put()).status,401);
  active=true;
  assert.equal((await put('index.html')).status,403);
  assert.equal((await put('faceit-games.json')).status,403);
  assert.equal((await put('tournament.json','other')).status,400);
  assert.deepEqual(await (await put()).json(),{content:{sha:'new'}});
  assert.equal(writes,1);
});

test('only confirmed games roll over, without server details or nested history',()=>{
  const body={format:'single',matches:[{id:'f1',map:'Nuke'}],teams:[],history:[{}],serverPassword:'test'};
  const publish='Publish new player draw and tournament groups';
  const next={};
  retainPending(body,next,publish);
  assert.deepEqual(next.pendingGames,[]);
  body.activeMatchId='f1';
  body.cloudSession={id:'nuke',fixture:'f1',map:'Nuke'};
  retainPending(body,next,publish);
  assert.equal(next.pendingGames.length,1);
  assert.equal(next.pendingGames[0].session.id,'nuke');
  assert.equal(next.pendingGames[0].tournament.serverPassword,undefined);
  assert.equal(next.pendingGames[0].tournament.history,undefined);
  const later={};
  retainPending(next,later,'Confirm match teams and map');
  assert.deepEqual(later.pendingGames,next.pendingGames);
  body.matches[0].result={scores:[13,10]};
  retainPending(body,next,publish);
  assert.equal(next.pendingGames.length,0);
});