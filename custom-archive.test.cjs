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
