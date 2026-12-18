const {test}=require('node:test');
const assert=require('node:assert/strict');
const {tournamentArchive,customTotals}=require('./custom-archive.js');

test('current stats include only verified participants in matching fixtures',()=>{
  const game={map:'Mirage',date:'2026-12-16T22:38:19Z',scores:[7,13],
    players:[{id:'a',side:1,kills:15,deaths:8,assists:4}]};
  const data={players:{a:'Alex',b:'Bob'},games:[game,{...game,map:'Nuke'},
    {...game,date:'2026-12-15T22:38:19Z'},{...game,scores:[13,7]}]};
  const cup={matches:[{map:'Mirage',result:{recordedAt:'2026-12-16T22:38:19.000Z',scores:[7,13]}},{}]};
  const filtered=tournamentArchive(data,cup);
  assert.deepEqual(filtered.games,[game]);
  assert.deepEqual(filtered.players,{a:'Alex'});
  assert.equal(customTotals(filtered)[0].wins,1);
  assert.deepEqual(tournamentArchive(data,{matches:[]}).players,{});
  assert.equal(data.games.length,4);
});

test('Steam awards use eligible verified players, measured averages and total K/D',()=>{
  const {steamPlayerAwards}=require('./manager.js');
  const game=(...players)=>({scores:[13,5],players});
  const p=(id,kills,deaths,adr,leetify,multi5k)=>({id,kills,deaths,adr,leetify,multi5k,assists:0,side:0});
  const rows=customTotals({players:{a:'A',b:'B',c:'C'},games:[
    game(p('a',12,4,90,-.02,1),p('b',10,0,100,-.01,0),p('c',30,0,200,.3,3)),
    game(p('a',8,6,120,0,0),p('b',10,5,80,null,1))
  ]});
  const awards=steamPlayerAwards(rows,2);
  assert.equal(awards.length,14);
  assert.deepEqual(awards.slice(4,8).map(a=>a.winners.map(w=>w.id)),[['a'],['a'],['b'],['a','b']]);
  assert.deepEqual(awards.slice(4,8).map(a=>a.metric),['105.00 ADR','-1.00 Leetify rating','4.00 K/D','1 ace']);
  const single=steamPlayerAwards(rows,1);
  assert.equal(single[6].metric,'∞ K/D');
  assert.equal(single[7].metric,'3 aces');
  assert.equal(steamPlayerAwards(rows.map(r=>({...r,aces:0})),2)[7].winners.length,0);
});

test('multi-kill awards count rounds and history only ranks a single verified game',()=>{
  const {steamPlayerAwards}=require('./manager.js');
  const player=(id,side,deaths,n)=>({id,side,deaths,kills:10,assists:1,multi2k:n,multi3k:3-n,multi4k:0});
  const games=[
    {scores:[13,7],players:[player('a',0,3,2),player('b',1,5,1),player('guest',1,0,50)]},
    {scores:[13,8],players:[player('a',0,7,2),player('b',1,2,1)]}
  ];
  const players={a:'Alex',b:'Bob',c:'Carol'};
  const awards=steamPlayerAwards(customTotals({players,games}),2);
  assert.deepEqual(awards.slice(8).map(a=>a.winners.map(p=>p.id)),[[],['b'],['a'],['b'],['a'],['a','b']]);
  assert.equal(awards[10].metric,'4 2K rounds');
  const match=steamPlayerAwards(customTotals({players,games:[games[0]]}),1,{singleMatch:true});
  assert.equal(match.length,12);
  assert.deepEqual(match.slice(8).map(a=>a.title),['Quad Killer','Triple Threat','Double Trouble','Survivor']);
  assert.deepEqual(match.slice(8).map(a=>a.winners.map(p=>p.id)),[[],['b'],['a'],['a']]);
  assert.equal(match[10].metric,'2 2K rounds');
  assert.equal(match[11].metric,'3 deaths');
  assert.equal(match[0].winners[0].id,'a');
  assert.equal(match[0].winners[0].kills,10);
  assert.equal(match[7].winners.length,0);
});

test('profile counts each shared award once per verified match and respects the selected games',()=>{
  const {steamPlayerAwards}=require('./manager.js');
  const {customProfile,playerHonours}=require('./custom-archive.js');
  const players={a:'Same name',b:'Same name',c:'No games'};
  const game=kills=>({map:'Italy',scores:[13,6],players:[
    {id:'a',side:0,kills,deaths:4,assists:2},
    {id:'b',side:1,kills:12,deaths:4,assists:3},
    {id:'guest',side:1,kills:40,deaths:1,assists:20}
  ]});
  const games=[game(12),game(15)];
  const counts=(id,subset=games)=>Object.fromEntries(playerHonours(players,customProfile({players,games:subset},id).games,id,steamPlayerAwards));
  assert.equal(counts('a')['Match MVP'],2);
  assert.equal(counts('b')['Match MVP'],1);
  assert.equal(counts('a',[games[1]])['Match MVP'],1);
  assert.equal(counts('a').Survivor,2);
  assert.equal(counts('a')['The Ace'],undefined);
  assert.equal(counts('b').Veteran,undefined);
  assert.deepEqual(counts('c'),{});
});

test('charts count maps once, filter players by map and order recent form without changing history',()=>{
  const {chartData}=require('./custom-archive.js');
  const games=Array.from({length:12},(_,i)=>({
    date:new Date(2026,11,12-i).toISOString(),map:i===11?'Nuke':'Mirage',scores:i===0?[12,12]:[13,5],
    players:[{id:'a',side:1,kills:10,deaths:5,assists:2,adr:i===0?75:null},{id:'guest',side:0}]
  }));
  const data={players:{a:'Alex',b:'Ben'},games};
  const {ranks,maps}=chartData(data,'Mirage','adr');
  assert.deepEqual(maps,[['Mirage',11],['Nuke',1]]);
  assert.equal(ranks.length,1);
  assert.equal(ranks[0].value,75);
  assert.equal(ranks[0].form.length,10);
  assert.equal(ranks[0].form.at(-1).outcome,'D');
  assert.equal(games[0].scores[0],12);
  assert.equal(chartData(data,null,'kd').ranks[0].value,2);
  assert.equal(chartData(data,'Nuke','adr').ranks[0].value,null);
  assert.equal(chartData(data,null,'rate').ranks[0].value,0);
  assert.equal(chartData(data,null,'kills').ranks[0].value,10);
});

test('profile links distinguish repeat fixtures and skip hidden or ambiguous results',()=>{
  const {profileMatchTarget}=require('./custom-archive.js');
  const game={date:'2026-12-18T12:00:00Z',map:'Mirage',scores:[13,7]};
  const fixture={id:'single',map:game.map,result:{recordedAt:game.date,scores:game.scores}};
  const entry=(id,m)=>({id,tournament:{matches:[m]}});
  const history=[entry('earlier',{...fixture,result:{...fixture.result,recordedAt:'2026-12-17T12:00:00Z'}}),entry('played',fixture)];
  assert.deepEqual(profileMatchTarget({history},game),{entryId:'played',fixture:'single'});
  assert.equal(profileMatchTarget({history}, {...game,scores:[7,13]}),null);
  assert.equal(profileMatchTarget({history:[...history,entry('duplicate',fixture)]},game),null);
  fixture.hiddenFromTimeline=true;
  assert.equal(profileMatchTarget({history},game),null);
  assert.deepEqual(profileMatchTarget({history,savedDraws:[{...fixture,hiddenFromTimeline:false,revision:'abc'}]},game),{revision:'abc'});
});
