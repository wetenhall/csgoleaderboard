import { Buffer } from 'node:buffer';
import { createCloud } from '../../../discord-bot/custom-games.cjs';
import { openTracking, storeTracking } from '../../../manager.js';

const endpoint='https://api.github.com/repos/wetenhall/csgoleaderboard/contents/tournament.json';
const source='https://api-public.cs-prod.leetify.com/';
const headers=token=>({Authorization:'Bearer '+token,'User-Agent':'wetenhall-leaderboard','Content-Type':'application/json'});
const fail=status=>{throw Object.assign(new Error('Request failed'),{status})};

// Anchor to the first whole cron minute after the saved timestamp.
export function pollDue(session,now){
  const minute=Math.floor(now/60000);
  if(session.finishedAt){
    const elapsed=minute-Math.ceil(Date.parse(session.finishedAt)/60000);
    return elapsed>=0 && elapsed<140 && (elapsed<20 || (elapsed-19)%3===0);
  }
  const age=minute-Math.ceil(Date.parse(session.at)/60000);
  return age>=70 && age<1440 && age%5===0;
}

export async function collect(env,request=fetch,now=Date.now()){
  const started=Date.now();
  let outcome='idle',initial,written=false;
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
    written=true;
    outcome=data.customSession?.leetifyError?'invalid-link':'published';
  };
  initial=await read();
  const root=initial.data;
  const jobs=[null,...(root.pendingGames||[])];
  let last='idle';
  for(const queued of jobs){
    if(queued && Date.now()-started>30000)break;
    const file=queued?{...queued.tournament,customSession:queued.session,activeMatchId:queued.session.fixture,
      savedDraws:(root.savedDraws||[]).filter(d=>d.result)}:root;
    const result=await processGame(file,queued);
    if(['published','archived','invalid-link'].includes(result) && written)return result;
    if(result==='scanned' || last==='idle')last=result;
  }
  return last;

  async function processGame(file,queued){
    outcome='idle';
    const s=file.customSession;
    const pending=file.savedDraws?.some(d=>d.leetifyMatchId&&!d.result&&!d.leetifyError);
    if(!pending){
      if(!s||file.gameProvider==='faceit'||file.activeMatchId!==s.fixture||
         file.matches.find(m=>m.id===s.fixture)?.hiddenFromTimeline)return 'idle';
      const age=now-Date.parse(s.at);
      if(!Number.isFinite(age)||age<0)return 'waiting';
      if(s.leetifyError&&s.leetifyMatchId)return 'invalid-link';
      if(!s.leetifyMatchId && !pollDue(s,now))return 'waiting';
    }
    const cloud=createCloud({SUPABASE_URL:env.url,SUPABASE_SECRET_KEY:env.service,
      LEETIFY_API_KEY:env.leetify,LEETIFY_CUSTOM_SOURCE:'leetify_match'},async(url,options)=>{
      if(!url.startsWith(source)&&!url.startsWith(env.url+'/rest/v1/'))fail(400);
      if(url.startsWith(source))outcome='scanned';
      const r=await request(url,{...options,redirect:'error'});
      if(url.endsWith('/cs_games')&&options.method==='POST'&&r.ok)outcome='archived';
      return r;
    });
    const tick=Math.floor(now/60000);
    async function poll(found=null){
      const r=await request(env.url+'/rest/v1/rpc/cs_match_poll',{
        method:'POST',headers:{...headers(env.service),apikey:env.service},redirect:'error',
        body:JSON.stringify({session_key:s.id,tick,match_key:found}),signal:AbortSignal.timeout(6000)
      });
      if(!r.ok)fail(r.status);
      return r.json();
    }
    // A history lookup and the subsequent detail request occupy separate slots.
    async function discover(players,leetify){
      const state=await poll();
      if(!state)return;
      if(state.candidate)return state.candidate;
      const player=players[state.player%players.length];
      const history=await leetify('v3/profile/matches?steam64_id='+player.steam_id);
      const mapKey=name=>String(name||'').toLowerCase().replace(/^(de|cs|ar)_/,'').replace(/\s/g,'');
      const ids=new Set();
      for(const h of history){
        const elapsed=Date.parse(h.finished_at)-Date.parse(s.at);
        if(elapsed>0 && elapsed<=7200000 && mapKey(h.map_name)===mapKey(s.map) &&
          (!h.data_source || h.data_source==='leetify_match') && /^[a-f0-9-]{36}$/i.test(h.id))ids.add(h.id);
      }
      if(ids.size===1)await poll([...ids][0]);
    }
    let first=true;
    async function save(files,message){
      if(!queued)return write(files,message);
      const {data,sha}=files['tournament.json'];
      const next=structuredClone(root);
      const index=next.pendingGames.findIndex(p=>p.session.id===s.id);
      if(index<0 || sha!==initial.sha)fail(409);
      if(data.customSession?.leetifyError){
        next.pendingGames[index].session=data.customSession;
      }else{
        const entry=data.history?.find(e=>e.id===data.autoHistoryId);
        if(!entry?.tournament.matches[0]?.result)fail(502);
        entry.id=s.id;
        next.history=[...(next.history||[]).filter(e=>e.id!==s.id),entry];
        next.pendingGames.splice(index,1);
      }
      await write({'tournament.json':{data:next,sha}},message);
      if(data.customSession?.leetifyError)outcome='invalid-link';
    }
    await cloud.sync({discover,read:async()=>{if(first){first=false;return {data:file,sha:initial.sha};}return read();},write:save});
    return outcome;
  }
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
