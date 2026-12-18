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
  assert.equal(awards.length,8);
  assert.deepEqual(awards.slice(4).map(a=>a.winners.map(w=>w.id)),[['a'],['a'],['b'],['a','b']]);
  assert.deepEqual(awards.slice(4).map(a=>a.metric),['105.00 ADR','-1.00 Leetify rating','4.00 K/D','1 ace']);
  const single=steamPlayerAwards(rows,1);
  assert.equal(single[6].metric,'∞ K/D');
  assert.equal(single[7].metric,'3 aces');
  assert.equal(steamPlayerAwards(rows.map(r=>({...r,aces:0})),2)[7].winners.length,0);
});
