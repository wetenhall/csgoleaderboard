import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';

const source=stripTypeScriptTypes(readFileSync(new URL('./functions/steam/index.ts',import.meta.url),'utf8').replace(/^import .*$/m,''));
const host='https://example.supabase.co';
const app='https://wetenhall.github.io';
const steam='https://steamcommunity.com/openid/login';
const ticket=crypto.randomUUID();
const signup=host+'/functions/v1/steam?site=1';
const account='76561198000000001';
const claimed='https://steamcommunity.com/openid/id/'+account;
const calls=[];
let serve,valid=true;
const db={
  async rpc(name,args){
    calls.push({name,args});
    return {data:name==='cs_start_site_link'?ticket:true};
  },
  from(){return this}, select(){return this}, eq(){return this}, gt(){return this}, single(){return {data:{ticket}}}
};
runInNewContext(source,{URL,URLSearchParams,Response,createClient:()=>db,
  Deno:{serve:fn=>{serve=fn},env:{get:key=>key==='SUPABASE_URL'?host:null}},
  fetch:async url=>url===steam?new Response('is_valid:'+valid):new Response(
    '<steamID64>'+account+'</steamID64><steamID><![CDATA[Example]]></steamID><avatarMedium><![CDATA[https://avatars.steamstatic.com/'+ 'a'.repeat(40)+'_medium.jpg]]></avatarMedium>')
});
function begin(origin){
  return serve(new Request(signup,{method:'POST',headers:{origin},body:new URLSearchParams({consent:'yes'})}));
}
function complete(callback){
  const url=new URL(callback);
  const data={ns:'http://specs.openid.net/auth/2.0',mode:'id_res',op_endpoint:steam,identity:claimed,claimed_id:claimed,
    return_to:callback,response_nonce:'test',signed:'op_endpoint,return_to,response_nonce,claimed_id,identity'};
  for(const [key,value] of Object.entries(data))url.searchParams.set('openid.'+key,value);
  return serve(new Request(url));
}
test('website Steam registration requires consent, signed identity and a separate site ticket',async()=>{
  await begin('https://example.org');
  await serve(new Request(signup));
  assert.equal(calls.length,0);
  const start=await begin(app);
  const location=new URL(start.headers.get('location'));
  assert.equal(location.origin+location.pathname,steam);
  const callback=location.searchParams.get('openid.return_to');
  assert.equal(callback,host+'/functions/v1/steam?ticket='+ticket+'&site=1');
  valid=false;
  assert.match((await complete(callback)).headers.get('location'),/steam=failed/);
  assert.equal(calls.length,1);
  valid=true;
  assert.equal((await complete(callback)).headers.get('location'),app+'/csgoleaderboard/?steam=linked#stats');
  assert.equal(calls.at(-1).args.site,true);
  assert.equal(calls.at(-1).args.verified_id,account);
  assert.equal(calls.at(-1).args.portrait,'a'.repeat(40));
  const bot=host+'/functions/v1/steam?ticket='+ticket;
  assert.equal((await complete(bot)).status,200);
  assert.equal(calls.at(-1).args.site,false);
});
