const test=require('node:test');
const assert=require('node:assert/strict');
const {setTimelineHidden}=require('./extras.js');
test('timeline removal and restore preserve fixtures, related results and other entries',()=>{
  const matches=[{id:'a',result:{scores:[13,7]}},{id:'b',result:{scores:[5,13]}}];
  const data={matches,autoHistoryId:'cup',history:[{id:'cup',tournament:{matches:structuredClone(matches)}}]};
  const target={entryId:'cup',fixture:'a'};
  const hidden=setTimelineHidden(data,target,true);
  assert.equal(hidden.history[0].tournament.matches[0].hiddenFromTimeline,true);
  assert.equal(hidden.matches[0].hiddenFromTimeline,true);
  assert.deepEqual(hidden.matches[1],matches[1]);
  assert.equal(matches[0].hiddenFromTimeline,undefined);
  assert.deepEqual(setTimelineHidden(hidden,target,false),data);
  assert.throws(()=>setTimelineHidden(data,{entryId:'other',fixture:'a'},true));
});
test('saved draws and pending matches have independent timeline visibility',()=>{
  const data={matches:[{id:'a'}],customSession:{id:'s',fixture:'a'},savedDraws:[{revision:'one'},{revision:'two'}]};
  const hidden=setTimelineHidden(data,{revision:'one'},true);
  assert.equal(hidden.savedDraws[0].hiddenFromTimeline,true);
  assert.deepEqual(hidden.savedDraws[1],data.savedDraws[1]);
  assert.deepEqual(setTimelineHidden(hidden,{revision:'one'},false),data);
  const pending=setTimelineHidden(data,{sessionId:'s',fixture:'a'},true);
  assert.equal(pending.matches[0].hiddenFromTimeline,true);
  assert.deepEqual(pending.customSession,data.customSession);
  assert.throws(()=>setTimelineHidden(data,{sessionId:'old',fixture:'a'},true));
});

test('team size separates completed results from drafts before pagination',()=>{
  const {historyBySize}=require('./extras.js');
  const drafts=Array.from({length:128},()=>({size:5,scored:false}));
  const scores=Array.from({length:19},()=>({size:5,scored:true}));
  const entries=[...drafts,...scores,{size:6,scored:true}];
  assert.deepEqual(historyBySize(entries,5),[scores,drafts]);
  assert.equal(entries.length,148);
});
