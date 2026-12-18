import {Buffer} from 'node:buffer';

const origin='https://wetenhall.github.io';
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,content-type,apikey,x-client-info','Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS','Cache-Control':'no-store'};
const respond=(status,data={})=>Response.json(data,{status,headers:cors});
const files=['tournament.json','discord-events.json','faceit-games.json'];
const repo='https://api.github.com/repos/wetenhall/csgoleaderboard/contents/';

export async function dashboard(req,env,request=fetch){
  if(req.headers.has('origin')&&req.headers.get('origin')!==origin)return respond(403);
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  const route=new URL(req.url).pathname.split('/').pop();
  const {url,key}=env;
  async function api(path,body,auth=key){
    return request(url+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{apikey:key,Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  }
  async function rpc(name,body){
    const r=await api('/rest/v1/rpc/'+name,body);
    if(!r.ok)throw Error('RPC unavailable');
    return r.json();
  }
  async function authorize(jwt){
    if(!jwt)return null;
    const r=await api('/auth/v1/user',undefined,jwt);
    if(!r.ok)return null;
    const user=await r.json();
    if(user.app_metadata?.leaderboard_admin!==true)return null;
    const claims=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString());
    if(!claims.session_id||claims.sub!==user.id)return null;
    return rpc('cs_admin_publisher',{actor:user.id,login_id:claims.session_id});
  }
  try{
    if(req.method==='POST'&&(route==='login'||route==='refresh')){
      const body=await req.json();
      const login=route==='login';
      if(login&&(body.username!=='admin'||typeof body.password!=='string'||!body.password||body.password.length>256))return respond(401);
      if(!login&&typeof body.refresh_token!=='string')return respond(401);
      const input=login?{email:await rpc('cs_login_alias',{}),password:body.password}:{refresh_token:body.refresh_token};
      const r=await api('/auth/v1/token?grant_type='+(login?'password':'refresh_token'),input);
      if(!r.ok)return respond(r.status===429?429:401);
      const {access_token,refresh_token,expires_in}=await r.json();
      if(!await authorize(access_token))return respond(403);
      return respond(200,{access_token,refresh_token,expires_in});
    }
    const auth=req.headers.get('Authorization')||'';
    if(!auth.startsWith('Bearer '))return respond(401);
    const jwt=auth.slice(7);
    if(route==='logout'&&req.method==='POST'){
      const r=await api('/auth/v1/logout?scope=local',{},jwt);
      return respond(r.ok?200:401);
    }
    const github=await authorize(jwt);
    if(!github)return respond(401);
    if(route==='session'&&req.method==='GET')return respond(200,{admin:true});
    if(!files.includes(route)||!['GET','PUT'].includes(req.method))return respond(403);
    let payload;
    if(req.method==='PUT'){
      if(route==='faceit-games.json')return respond(403);
      const {sha,content,branch,message}=await req.json();
      if(branch!=='main'||typeof sha!=='string'||!/^([a-f0-9]{40})$/.test(sha)||
         typeof content!=='string'||content.length>1398100||typeof message!=='string'||!message.trim())return respond(400);
      try{
        const data=JSON.parse(Buffer.from(content,'base64').toString('utf8'));
        if(!Array.isArray(route==='tournament.json'?data.matches:data.events))return respond(400);
      }catch{return respond(400);}
      payload=JSON.stringify({sha,content,branch:'main',message:message.slice(0,200)});
    }
    const result=await request(repo+route+(payload?'':'?ref=main'),{method:req.method,body:payload,redirect:'error',
      headers:{Authorization:'Bearer '+github,'User-Agent':'wetenhall-admin','Content-Type':'application/json'},signal:AbortSignal.timeout(18000)});
    if(!result.ok)return respond([409,422].includes(result.status)?409:502);
    const file=await result.json();
    return respond(200,payload?{content:{sha:file.content.sha}}:{sha:file.sha,content:file.content});
  }catch{return respond(503);}
}
if(typeof Deno!=='undefined')Deno.serve(req=>dashboard(req,{
  url:Deno.env.get('SUPABASE_URL'),key:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
}));
