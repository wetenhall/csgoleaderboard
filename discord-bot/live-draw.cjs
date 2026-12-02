const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
function createLiveDraw({siteOrigin,eventById,applicationId,readPort=4180,writePort=4181}){
  const states=new Map(),instances=new Map();
  const files=new Map([
    ['/',['viewer.html','text/html']],['/viewer.js',['viewer.js','text/javascript']],
    ['/sdk.js',['sdk.js','text/javascript']],['/draw-canvas.js',['../draw-canvas.js','text/javascript']]
  ]);
  function reply(res,status,body,type='application/json'){
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(body);
  }
  const reader=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(req.method!=='GET')return reply(res,405);
    if(url.pathname==='/config')return reply(res,200,JSON.stringify({clientId:applicationId()}));
    if(url.pathname==='/state'){
      const event=eventById(instances.get(url.searchParams.get('instance')));
      if(!event)return reply(res,404);
      const state=states.get(event.id) || {phase:'waiting',teams:[],spin:null};
      return reply(res,200,JSON.stringify({title:event.title,now:Date.now(),...state}));
    }
    const file=files.get(url.pathname);
    if(!file)return reply(res,404);
    fs.readFile(path.join(__dirname,file[0]),(err,data)=>reply(res,err?500:200,err?undefined:data,file[1]));
  });
  const writer=http.createServer(async(req,res)=>{
    if(req.headers.host!=='127.0.0.1:'+writer.address().port || req.headers.origin!==siteOrigin)return reply(res,403);
    res.setHeader('Access-Control-Allow-Origin',siteOrigin);
    res.setHeader('Access-Control-Allow-Private-Network','true');
    res.setHeader('Access-Control-Allow-Headers','Content-Type');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    if(req.method==='OPTIONS')return reply(res,204);
    const id=/^\/draw\/([\w-]{1,80})$/.exec(req.url)?.[1];
    if(req.method!=='POST' || !id || !eventById(id))return reply(res,404);
    if(req.headers['content-type']!=='application/json')return reply(res,415);
    try{
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>65536)return reply(res,413);chunks.push(chunk);}
      const {phase,teams,spin}=JSON.parse(Buffer.concat(chunks));
      const name=s=>typeof s==='string' && s.length<=128;
      if(!['waiting','drawing','published'].includes(phase)||!Array.isArray(teams)||teams.length>64||
        !teams.every(t=>name(t.name)&&Array.isArray(t.players)&&t.players.length<=64&&t.players.every(name)))return reply(res,400);
      if(spin && (!['wheel','case'].includes(spin.mode)||!Array.isArray(spin.names)||spin.names.length>64||
        !spin.names.every(name)||!Number.isInteger(spin.index)||spin.index<0||spin.index>=spin.names.length||
        !Number.isFinite(spin.started)||![0,6800].includes(spin.duration)))return reply(res,400);
      states.set(id,{phase,teams:teams.map(({name,players})=>({name,players})),spin:spin?{mode:spin.mode,names:spin.names,index:spin.index,started:spin.started,duration:spin.duration}:null});
      reply(res,204);
    }catch{reply(res,400);}
  });
  reader.listen(readPort,'127.0.0.1');writer.listen(writePort,'127.0.0.1');
  return {attach(instance,id){instances.set(instance,id);},reader,writer};
}
module.exports={createLiveDraw};
