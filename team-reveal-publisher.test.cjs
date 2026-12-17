const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function setup(fetch){
  const window={},timers=new Set();
  vm.runInNewContext(fs.readFileSync(require.resolve('./team-reveal-publisher.js'),'utf8'),{
    window,fetch,AbortSignal,AbortController,setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)
  });
  return {publisher:window.teamRevealPublisher,status:{textContent:''},timers};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('offline retries keep a stable status and send only the latest draft',async()=>{
  const sent=[];
  const {publisher,status,timers}=setup(async(_,options)=>{
    sent.push(JSON.parse(options.body));return {ok:sent.length>1};
  });
  publisher.send('current',1,status);
  await settle();
  const offline=status.textContent;
  assert.match(offline,/Offline/);
  publisher.send('current',2,status);
  publisher.send('current',3,status);
  assert.equal(timers.size,1);
  [...timers][0]();
  assert.equal(status.textContent,offline);
  await settle();
  assert.deepEqual(sent,[1,3]);
  assert.equal(status.textContent,'Discord live');
});
test('disabling broadcast clears offline retries and ignores late responses',async()=>{
  const {publisher,status,timers}=setup(async()=>({ok:false}));
  publisher.send('current',1,status);
  await settle();
  publisher.stop('current',status);
  assert.equal(timers.size,0);
  publisher.send('current',2,status);
  publisher.stop('current',status);
  await settle();
  assert.equal(status.textContent,'');
  assert.equal(timers.size,0);
});
