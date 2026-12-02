const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
function createLiveDraw({siteOrigin,eventById,applicationId,readPort=4180,writePort=4181}){
  let current={phase:'waiting',teams:[],spin:null};
  const instances=new Set();
  const files=new Map([
    ['/',['viewer.html','text/html']],['/viewer.js',['viewer.js','text/javascript']],
    ['/sdk.js',['sdk.js','text/javascript']],['/draw-canvas.js',['../draw-canvas.js','text/javascript']]
  ]);
  const website=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const waiting=website.match(/<dialog id="waiting-screen"[\s\S]*?<\/dialog>/)[0]
    .replace('<dialog ','<dialog open ').replace(/<button id="close-waiting-screen"[\s\S]*?<\/button>/,'');
  const brand=require('../tournament.json').headers?.brand || 'Pull up gang';
  const stylesheet=fs.readFileSync(path.join(__dirname,'../styles.css'),'utf8');
  files.set('/styles.css',['../styles.css','text/css']);
  for(const [,asset] of stylesheet.matchAll(/url\(['"]?(assets\/(?:fonts\/[\w-]+\.ttf|images\/waiting-[\w-]+\.(?:jpg|png)))['"]?\)/g)){
    files.set('/'+asset,['../'+asset,asset.endsWith('.ttf')?'font/ttf':asset.endsWith('.png')?'image/png':'image/jpeg']);
  }
  function reply(res,status,body,type='application/json'){
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(body);
  }
  const musicFile=path.join(__dirname,'../assets/audio/cs2-main-menu.mp3');
  function streamMusic(req,res){
    const size=fs.statSync(musicFile).size;
    const range=req.headers.range;
    const bytes=range && /^bytes=(\d+)-(\d*)$/.exec(range);
    const start=bytes?Number(bytes[1]):0,end=bytes && bytes[2]?Math.min(size-1,Number(bytes[2])):size-1;
    if(range && (!bytes || start>end)){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}
    const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':end-start+1,'Cache-Control':'public, max-age=86400'};
    if(bytes)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    res.writeHead(bytes?206:200,headers);
    if(req.method==='HEAD')return res.end();
    const stream=fs.createReadStream(musicFile,{start,end});
    res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);
  }
  files.set('/assets/images/csgo-chroma-2-case.png',['../assets/images/csgo-chroma-2-case.png','image/png']);
  files.set('/watch-panel.js',['../watch-panel.js','text/javascript']);
  files.set('/app.js',['../app.js','text/javascript']);
  const reader=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/music.mp3' && ['GET','HEAD'].includes(req.method))return streamMusic(req,res);
    if(req.method!=='GET')return reply(res,405);
    if(url.pathname==='/config')return reply(res,200,JSON.stringify({clientId:applicationId(),brand}));
    if(url.pathname==='/state'){
      if(!instances.has(url.searchParams.get('instance')))return reply(res,404);
      return reply(res,200,JSON.stringify({title:'Live team creation',now:Date.now(),...current}));
    }
    if(url.pathname==='/'){
      const page=fs.readFileSync(path.join(__dirname,'viewer.html'),'utf8').replace('<!-- waiting-screen -->',waiting);
      return reply(res,200,page,'text/html');
    }
    if(/^\/map-art\/(?:de|cs)_[a-z0-9_]+_png\.png$/.test(url.pathname)){
      try{const image=await fetch('https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/thumbs/'+url.pathname.split('/').pop(),{signal:AbortSignal.timeout(8000)});
        if(!image.ok)return reply(res,404);res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'});return res.end(Buffer.from(await image.arrayBuffer()));
      }catch{return reply(res,502);}
    }
    const art=/^\/assets\/images\/(?:faction-(?:t|ct)|agents\/[a-z-]+)\.png$/.test(url.pathname);
    const file=art?['..'+url.pathname,'image/png']:files.get(url.pathname);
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
    if(req.method!=='POST' || (!id || (id!=='current' && !eventById(id))))return reply(res,404);
    if(req.headers['content-type']!=='application/json')return reply(res,415);
    try{
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>524288)return reply(res,413);chunks.push(chunk);}
      const {phase,teams,spin,preview,title,match,map,music,detail}=JSON.parse(Buffer.concat(chunks));
      const name=s=>typeof s==='string' && s.length<=128;
      if(!['waiting','drawing','published'].includes(phase)||!Array.isArray(teams)||teams.length>64||
        !teams.every(t=>name(t.name)&&Array.isArray(t.players)&&t.players.length<=64&&t.players.every(name)))return reply(res,400);
      if(spin && (!['wheel','case'].includes(spin.mode)||!Array.isArray(spin.names)||spin.names.length>64||
        !spin.names.every(name)||!Number.isInteger(spin.index)||spin.index<0||spin.index>=spin.names.length||
        !Number.isFinite(spin.started)||![0,6800].includes(spin.duration)))return reply(res,400);
      const pool=preview && ['wheel','case'].includes(preview.mode) && Array.isArray(preview.names) && preview.names.length<=64 && preview.names.every(name)?{mode:preview.mode,names:preview.names}:null;
      const validMatch=phase==='published' && match && teams.length===2 && name(match.map) && ['Upcoming','Final','Playing now'].includes(match.status) && Array.isArray(match.order) && ['0,1','1,0'].includes(match.order.join(',')) && Number.isInteger(match.size) && (!match.scores || (Array.isArray(match.scores)&&match.scores.length===2&&match.scores.every(Number.isInteger)));
      const selection=phase==='drawing' && map && name(map.method) && name(map.selected)?{method:map.method,selected:map.selected,bans:Array.isArray(map.bans)?map.bans.filter(name).slice(0,64):[]}:null;
      const track=music && Number.isFinite(music.position) && music.position>=0 && Number.isFinite(music.at) && Number.isFinite(music.volume)?{playing:music.playing===true,position:music.position,at:music.at,volume:Math.max(0,Math.min(1,music.volume))}:null;
      const draft=detail && ['wheel','case','captains','manual','rivalry','balanced','random'].includes(detail.method) && name(detail.label) && Number.isInteger(detail.size) && detail.size>0 && detail.size<=64 && Number.isInteger(detail.total) && detail.total>=0 && detail.total<=64 && Array.isArray(detail.notes)?{method:detail.method,label:detail.label,size:detail.size,total:detail.total,notes:detail.notes.filter(v=>typeof v==='string' && v.length<=256).slice(0,128)}:null;
      if(draft && detail.panels && typeof detail.panels==='object'){
        draft.panels={};
        for(const key of ['setup','method','maps','roster'])if(detail.panels[key]?.tag && Array.isArray(detail.panels[key].children))draft.panels[key]=detail.panels[key];
        if(typeof detail.panels.summary==='string')draft.panels.summary=detail.panels.summary.slice(0,512);
      }
      const rv=detail?.rivalryView;
      const shortText=v=>typeof v==='string' && v.length<=512;
      if(draft?.method==='rivalry' && rv && shortText(rv.summary) && shortText(rv.status) && Array.isArray(rv.picks) && rv.picks.length<=2 && rv.picks.every(shortText) && Array.isArray(rv.pairs) && rv.pairs.length<=32 && rv.pairs.every(shortText)){
        draft.rivalryView={summary:rv.summary,status:rv.status,revealing:rv.revealing===true,picks:rv.picks,pairs:rv.pairs};
      }
      const cv=detail?.captainView;
      if(draft?.method==='captains' && cv && Array.isArray(cv.names) && cv.names.length<=2 && cv.names.every(name) && Array.isArray(cv.cases) && cv.cases.length<=64 && cv.cases.every(c=>c && name(c.player) && name(c.team))){
        draft.captainView={names:cv.names,turn:[0,1].includes(cv.turn)?cv.turn:-1,cases:cv.cases.map(c=>({opening:c.opening===true,player:c.player,team:c.team}))};
      }
      current={phase,detail:draft,map:selection,music:track,title:name(title)&&title?title:'Live team creation',match:validMatch?{map:match.map,status:match.status,order:match.order,size:match.size,scores:match.scores,winner:match.winner}:null,preview:pool,teams:teams.map(({name,players})=>({name,players})),spin:spin?{mode:spin.mode,names:spin.names,index:spin.index,started:spin.started,duration:spin.duration}:null};
      reply(res,204);
    }catch{reply(res,400);}
  });
  reader.listen(readPort,'127.0.0.1');writer.listen(writePort,'127.0.0.1');
  return {attach(instance){instances.add(instance);},reader,writer};
}
module.exports={createLiveDraw};
