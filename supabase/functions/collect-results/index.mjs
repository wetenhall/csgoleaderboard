import { Buffer } from 'node:buffer';
import { createCloud } from '../../../discord-bot/custom-games.cjs';
import { openTracking, storeTracking } from '../../../manager.js';

const endpoint='https://api.github.com/repos/wetenhall/csgoleaderboard/contents/tournament.json';
const source='https://api-public.cs-prod.leetify.com/';
const headers=token=>({Authorization:'Bearer '+token,'User-Agent':'wetenhall-leaderboard','Content-Type':'application/json'});
const fail=status=>{throw Object.assign(new Error('Request failed'),{status})};

export async function collect(env,request=fetch,now=Date.now()){
  let outcome='idle',initial;
  const github=async(method,body)=>{
    const response=await request(endpoint+(method==='GET'?'?ref=main':''),{
      method,headers:headers(env.github),redirect:'error',signal:AbortSignal.timeout(10000),
      body:body&&JSON.stringify(body)
    });
    if(!response.ok)fail(response.status);
    return response.json();
  };
  const read=async()=>{
    const {sha,content}=await github('GET');
    if(!sha||!content)fail(502);
    const data=openTracking(JSON.parse(Buffer.from(content,'base64').toString('utf8')));
    return {sha,data};
  };
  const write=async(files,message)=>{
    const {sha,data}=files['tournament.json'];
    const content=Buffer.from(JSON.stringify(storeTracking(data),null,2)+'\n').toString('base64');
    await github('PUT',{sha,content,message,branch:'main'});
    outcome=data.customSession?.leetifyError?'invalid-link':'published';
  };
  initial=await read();
  const file=initial.data,s=file.customSession;
  const pending=file.savedDraws?.some(d=>d.leetifyMatchId&&!d.result&&!d.leetifyError);
  if(!pending){
    if(!s||file.gameProvider==='faceit'||file.activeMatchId!==s.fixture||
       file.matches.find(m=>m.id===s.fixture)?.hiddenFromTimeline)return 'idle';
    const age=now-Date.parse(s.at);
    if(!Number.isFinite(age)||age<0)return 'waiting';
    if(s.leetifyError&&s.leetifyMatchId)return 'invalid-link';
    if(!s.leetifyMatchId && (age>=86400000 || (age>7200000 && new Date(now).getUTCMinutes()%10!==0)))return 'waiting';
  }
  const cloud=createCloud({SUPABASE_URL:env.url,SUPABASE_SECRET_KEY:env.service,
    LEETIFY_API_KEY:env.leetify,LEETIFY_CUSTOM_SOURCE:'leetify_match'},async(url,options)=>{
    if(!url.startsWith(source)&&!url.startsWith(env.url+'/rest/v1/'))fail(400);
    if(url.startsWith(source))outcome='scanned';
    const r=await request(url,{...options,redirect:'error'});
    if(url.endsWith('/cs_games')&&options.method==='POST'&&r.ok)outcome='archived';
    return r;
  });
  let first=true;
  await cloud.sync({read:async()=>{if(first){first=false;return initial;}return read();},write});
  return outcome;
}

export async function handler(req,env,request=fetch){
  const ticket=req.headers.get('x-collector-ticket');
  if(req.method!=='POST'||!ticket||!/^[-a-f0-9]{36}$/.test(ticket))return new Response(null,{status:403});
  try{
    const {url,service}=env;
    const auth=await request(url+'/rest/v1/rpc/cs_collector_config',{
      method:'POST',headers:{...headers(service),apikey:service},redirect:'error',
      body:JSON.stringify({ticket}),signal:AbortSignal.timeout(6000)
    });
    if(!auth.ok)fail(503);
    const config=await auth.json();
    if(!config)return new Response(null,{status:403});
    if(!config.github||!config.leetify)fail(503);
    return new Response(await collect({...env,...config},request));
  }catch(error){
    return new Response(null,{status:[401,403,404,409,429,503].includes(error.status)?error.status:502});
  }
}

if(typeof Deno!=='undefined')Deno.serve(req=>handler(req,{
  url:Deno.env.get('SUPABASE_URL'),service:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
}));
