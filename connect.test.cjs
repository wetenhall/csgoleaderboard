'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const {storeTracking}=require('./manager.js');
const {validServerAddress,serverConnectionCommand,parseServerConnection}=require('./game-night.js');
const serverAddress='192.0.2.123:27015';
const base={serverAddress,serverRequiresPassword:true,discordEventId:'game',serverSetupAt:'new'};
async function setup(data=base,extra={}){
 const nodes={},requests=[];
 const node=()=>({addEventListener(k,fn){this[k]=fn;},append(child){this.child=child;},prepend(child){this.child=child;},showModal(){this.open=true;},focus(){},removeAttribute(k){delete this[k];},click(){this.onclick({preventDefault(){}});}});
 const document={createElement:node,getElementById:id=>nodes[id]??=node()};
 const location={href:'https://example.test/',search:''},window=node(),copied=[];
 vm.runInNewContext(fs.readFileSync('connect.js','utf8'),{
   document,window,location,URL,URLSearchParams,validServerAddress,serverConnectionCommand,parseServerConnection,
   fetch:async(path,options)=>{requests.push([path,options]);return {ok:true,json:async()=>data};},
   navigator:{clipboard:{writeText:async s=>copied.push(s)}}
 });
 await window.openPrivateMatch(new URLSearchParams({event:'game',draw:'new',autoconnect:'1',...extra}));
 return {nodes,requests,location,input:nodes.connection.child.child,copied};
}
test('password stays out of website storage, the displayed command and link attributes',async()=>{
 const source={serverAddress,serverPassword:'fake-marker'};
 assert.deepEqual(storeTracking(source),{serverAddress,serverRequiresPassword:true});
 assert.equal(source.serverPassword,'fake-marker');
 const {nodes,requests,location,input}=await setup();
 assert.equal(input.type,'password');
 assert.equal(location.href,'https://example.test/');
 input.value='connect '+serverAddress+'; password "fake-marker !"';
 nodes.launch.click();
 assert.equal(location.href,'steam://connect/'+serverAddress+'/fake-marker%20!');
 assert.equal(nodes.launch.href,'#');
 assert.equal(input.value,'');
 assert.equal(nodes.command.textContent,serverAddress);
 assert.equal(requests.length,1);
 assert.equal(requests[0][0],'tournament.json');
});
test('reject a wrong server, stale draw, empty password and injected command',async()=>{
 const {nodes,location,input}=await setup();
 for(const text of ['','connect other:27015; password fake-marker','connect '+serverAddress+'; password test; quit']){
  input.value=text;nodes.launch.click();assert.equal(location.href,'https://example.test/');
 }
 assert.equal((await setup(base,{draw:'old'})).nodes.connection.hidden,true);
 assert.equal((await setup(base,{event:'old'})).nodes.connection.hidden,true);
});
test('copy on explicit request and keep passwordless Steam auto-launch',async()=>{
 const {nodes,input,copied}=await setup();
 input.value='fake-marker';
 await nodes.copy.onclick();
 assert.deepEqual(copied,['connect '+serverAddress+'; password "fake-marker"']);
 assert.equal(input.value,'');
 const open=await setup({...base,serverRequiresPassword:false});
 assert.equal(open.location.href,'steam://connect/'+serverAddress);
});
