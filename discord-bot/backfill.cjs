const fs=require('node:fs'),path=require('node:path');
const {normalizeLeetifyMatch}=require('../fixture-import.js');

// Only the immutable Supabase archive supplies match IDs. Never discover unrelated games.
function additions(game,raw,people,source,stats){
  const key=s=>s.toLowerCase().replace(/^(cs|de)_/,'').replace(/\s/g,'');
  if(!source || /^(matchmaking|faceit|premier|competitive)$/i.test(source) || raw.data_source!==source || raw.id!==game.match_id ||
    Date.parse(raw.finished_at)!==Date.parse(game.finished_at) || key(raw.map_name)!==key(game.map))
    throw Error('Archive mismatch');
  normalizeLeetifyMatch(raw);
  const bySteam=new Map(raw.stats.map(p=>[p.steam64_id,p]));
  if(bySteam.size!==raw.stats.length)throw Error('Duplicate Steam player');
  const existing=new Map(game.players.map(p=>[p.id,p.side]));
  const found=people.filter(p=>!existing.has(p.id)&&bySteam.has(p.steam_id));
  if(!found.some(p=>p.pending))return [];
  // A stored score can be reversed from Leetify. Existing IDs also disambiguate draws.
  const orders=[raw.team_scores,[...raw.team_scores].reverse()].filter(order=>
    order.every((t,i)=>t.score===game.scores[i]) && people.every(p=>!existing.has(p.id) ||
      bySteam.get(p.steam_id)?.initial_team_number===order[existing.get(p.id)].team_number));
  if(orders.length!==1)throw Error('Unverified team order');
  return found.filter(p=>p.pending).map(p=>{
    const row=bySteam.get(p.steam_id);
    const side=orders[0].findIndex(t=>t.team_number===row.initial_team_number);
    return {...stats(row,p.id,side),backfilled:true};
  });
}

function worker({db,leetify,source,stats,file,now=Date.now}){
  let running=false,resume=0;
  const retry=new Map();
  const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
  function save(){
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  async function list(table,columns){
    const rows=[];
    for(;;){
      const page=await db(table+'?select='+columns+'&order='+columns.split(',')[0]+'&limit=100&offset='+rows.length);
      rows.push(...page);
      if(page.length<100)return rows;
    }
  }
  return async function tick(){
    if(running || now()<resume)return;
    running=true;
    try{
      const people=await list('cs_players','id,steam_id');
      const fresh=people.filter(p=>!Object.hasOwn(state,p.id));
      if(fresh.length){
        // Freeze each player's list once so later guest signups stay untracked.
        const games=await list('cs_games','match_id,players');
        for(const p of fresh)state[p.id]=games.filter(g=>!g.players.some(x=>x.id===p.id)).map(g=>g.match_id);
        save();
      }
      const queue=new Set(people.flatMap(p=>state[p.id]));
      for(const id of [...queue].filter(id=>!(retry.get(id)>now())).slice(0,3)){
        const [game]=await db('cs_games?match_id=eq.'+id);
        try{
          for(const p of people)p.pending=state[p.id].includes(id);
          if(game && people.some(p=>p.pending&&!game.players.some(x=>x.id===p.id))){
            const raw=await leetify('v2/matches/'+id);
            const extra=additions(game,raw,people,source,stats);
            if(extra.length){
              // Compare and swap. A concurrent update will be re-read on the next pass.
              const saved=await db('cs_games?match_id=eq.'+id+'&players=eq.'+encodeURIComponent(JSON.stringify(game.players))+'&select=match_id',
                'PATCH',{players:[...game.players,...extra]},true);
              if(saved.length!==1)throw Error('Concurrent archive change');
            }
          }
          retry.delete(id);
          for(const p of people)if(p.pending)state[p.id]=state[p.id].filter(x=>x!==id);
        }catch(error){
          if(error.status===429){resume=now()+300000;return;}
          if(error.status===401||error.status===403)throw error;
          retry.set(id,now()+3600000);
          console.warn('Historical match unavailable. Will retry.');
        }
        save();
      }
    }finally{running=false;}
  };
}
module.exports={worker,additions};
