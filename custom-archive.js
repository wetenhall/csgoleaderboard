function customTotals({players,games}){
  const rows=new Map(Object.entries(players).map(([id,name])=>[id,{id,name,games:0,wins:0,draws:0,kills:0,deaths:0,assists:0,adrSum:0,adrCount:0,leetifySum:0,leetifyCount:0,aces:0,multi2k:0,multi3k:0,multi4k:0}]));
  for(const game of games)for(const p of game.players){
    const row=rows.get(p.id);
    if(!row)continue;
    row.games++;
    for(const key of ['adr','leetify'])if(Number.isFinite(p[key])){
      row[key+'Sum']+=p[key];
      row[key+'Count']++;
    }
    for(const key of ['multi2k','multi3k','multi4k'])if(Number.isFinite(p[key]))row[key]+=p[key];
    if(Number.isFinite(p.multi5k))row.aces+=p.multi5k;
    const diff=game.scores[p.side]-game.scores[1-p.side];
    if(diff>0)row.wins++;
    if(diff===0)row.draws++;
    for(const key of ['kills','deaths','assists'])row[key]+=p[key];
  }
  return [...rows.values()].sort((a,b)=>b.wins-a.wins||b.kills-a.kills||a.name.localeCompare(b.name));
}
const customMetrics=[
  ['kills','Kills'],['assists','Assists'],['deaths','Deaths'],['kd','K/D'],
  ['adr','ADR'],['kast','KAST'],['multi2k','2K'],['multi3k','3K'],
  ['multi4k','4K'],['multi5k','5K'],['hltv','HLTV Rating'],
  ['leetify','Leetify Rating'],['performance','Personal Performance']
];
function metricValue(p,key){
  if(Number.isFinite(p[key]))return p[key];
  if(key==='kd' && p.deaths>0)return p.kills/p.deaths;
  return null;
}
function customAverages(games){
  return customMetrics.map(([key,label])=>{
    const values=games.map(({player})=>metricValue(player,key)).filter(Number.isFinite);
    return {key,label,count:values.length,value:values.length?values.reduce((a,b)=>a+b,0)/values.length:null};
  });
}
function formatCustomStat(key,value,average=false){
  if(!Number.isFinite(value))return '—';
  if(key==='leetify')return (value>0?'+':'')+(100*value).toFixed(2);
  if(key==='kast')return value.toFixed(1)+'%';
  if(!average && ['kills','assists','deaths','multi2k','multi3k','multi4k','multi5k'].includes(key))return String(value);
  return value.toFixed(2);
}
function customProfile(data,id){
  const games=[],maps=new Map();
  for(const game of data.games){
    const player=game.players.find(p=>p.id===id);
    if(!player)continue;
    const scores=[game.scores[player.side],game.scores[1-player.side]];
    const outcome=scores[0]===scores[1]?'Draw':scores[0]>scores[1]?'Win':'Loss';
    games.push({game,player,scores,outcome});
    const map=maps.get(game.map)||{name:game.map,games:0,wins:0,kills:0,deaths:0};
    map.games++;map.wins+=Number(outcome==='Win');map.kills+=player.kills;map.deaths+=player.deaths;
    maps.set(game.map,map);
  }
  return {games,maps:[...maps.values()].sort((a,b)=>b.games-a.games)};
}
function matchHonours(players,game,rank=steamPlayerAwards){
  const roster=Object.fromEntries(game.players.filter(p=>Object.hasOwn(players,p.id)).map(p=>[p.id,players[p.id]]));
  const awards=rank(customTotals({players:roster,games:[game]}),1,{singleMatch:true});
  awards[0].title='Match MVP';
  return awards;
}
function playerHonours(players,games,id,rank=steamPlayerAwards){
  const counts=new Map();
  for(const {game} of games){
    for(const {title,winners} of matchHonours(players,game,rank)){
      if(winners.some(w=>w.id===id))counts.set(title,(counts.get(title)||0)+1);
    }
  }
  return [...counts].sort((a,b)=>b[1]-a[1]);
}
function sameArchiveGame(game,result,map){
  return !!result?.recordedAt && Date.parse(result.recordedAt)===Date.parse(game.date) &&
    (map || result.importSource?.map)===game.map && game.scores.every((score,i)=>score===result.scores[i]);
}
function profileMatchTarget(tournament,game){
  const targets=[];
  const matches=m=>!m.hiddenFromTimeline && !m.skipped && sameArchiveGame(game,m.result,m.map);
  for(const entry of tournament?.history || []){
    for(const m of entry.tournament.matches){
      if(matches(m))targets.push({entryId:entry.id,fixture:m.id});
    }
  }
  for(const draw of tournament?.savedDraws || []){
    if(matches(draw))targets.push({revision:draw.revision});
  }
  return targets.length===1?targets[0]:null;
}
function tournamentArchive(data,tournament){
  const games=data.games.filter(game=>tournament?.matches?.some(({result,map})=>sameArchiveGame(game,result,map)));
  const ids=new Set(games.flatMap(game=>game.players.map(p=>p.id)));
  const players=Object.fromEntries(Object.entries(data.players).filter(([id])=>ids.has(id)));
  return {...data,games,players};
}
function chartData(data,map,metric){
  const counts=new Map(),form=new Map();
  for(const g of data.games)counts.set(g.map,(counts.get(g.map)||0)+1);
  const maps=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const games=data.games.filter(g=>!map||g.map===map).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  for(const g of games)for(const p of g.players){
    if(!Object.hasOwn(data.players,p.id))continue;
    if(!form.has(p.id))form.set(p.id,[]);
    const diff=g.scores[p.side]-g.scores[1-p.side];
    form.get(p.id).push({game:g,side:p.side,outcome:diff>0?'W':diff<0?'L':'D'});
  }
  const ranks=customTotals({players:data.players,games}).filter(p=>p.games).map(p=>{
    const value={wins:p.wins,rate:100*p.wins/p.games,kd:p.kills/p.deaths,kills:p.kills/p.games,adr:p.adrSum/p.adrCount}[metric];
    return {...p,value:Number.isFinite(value)?value:null,form:form.get(p.id).slice(-10)};
  }).sort((a,b)=>(b.value??-1)-(a.value??-1)||b.games-a.games);
  return {maps,ranks,scale:metric==='rate'?100:Math.max(1,...ranks.map(p=>p.value||0))};
}
if(typeof module!=='undefined')module.exports={profileMatchTarget,chartData,playerHonours,tournamentArchive,customTotals,customProfile,customAverages,formatCustomStat};
const customArchive=typeof document==='undefined'?null:(()=>{
  const root=document.getElementById('panel-stats');
  const config=document.querySelector('meta[name="custom-archive"]');
  const status=document.getElementById('custom-status');
  if(!root || !config){if(status)status.textContent='Steam stats unavailable';return null;}
  const steamButton=document.getElementById('link-steam');
  document.getElementById('steam-signup-form').action=config.content+'/functions/v1/steam?site=1';
  steamButton.hidden=false;
  steamButton.onclick=()=>document.getElementById('steam-signup').showModal();
  const pageURL=new URL(location.href);
  const steamStatus=pageURL.searchParams.get('steam');
  if(['linked','failed'].includes(steamStatus)){
    const feedback=document.getElementById('steam-feedback');
    feedback.textContent=steamStatus==='linked'?
      'Steam linked. New profiles may take a few minutes to show previous games. For Discord events, use /cssteam with the same account.':
      'Steam registration was cancelled or could not be verified. Choose Link Steam to try again.';
    feedback.hidden=false;
    pageURL.searchParams.delete('steam');
    history.replaceState(history.state,'',pageURL);
  }
  function node(tag,text){
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    return el;
  }
  function table(headers,rows){
    const wrap=node('div'),grid=node('table');
    wrap.className='custom-scroll';
    const tr=grid.createTHead().insertRow();
    for(const h of headers)tr.append(node('th',h));
    const body=grid.createTBody();
    for(const row of rows){
      const line=body.insertRow();
      for(const value of row)line.insertCell().append(value instanceof Node?value:String(value));
    }
    wrap.append(grid);
    return wrap;
  }
  const dialog=document.getElementById('custom-profile');
  const content=document.getElementById('custom-profile-content');
  const search=document.getElementById('custom-search');
  let last='',archive,rows=[],selected,source,tournament,currentOnly=false;
  const filters=document.querySelectorAll('#stats-filters button');
  for(const button of filters)button.onclick=()=>{
    currentOnly=button.dataset.period==='current';
    for(const choice of filters)choice.setAttribute('aria-pressed',String(choice===button));
    renderPeriod();
  };
  let openHistoryMatch;
  function setTournament(data,openMatch){
    openHistoryMatch=openMatch;
    tournament=data;
    if(currentOnly)renderPeriod();
  }
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const carousel=document.getElementById('award-carousel');
  const track=document.getElementById('player-awards');
  const template=carousel.cloneNode(true);
  let matchNumber=0;
  const controls=new WeakMap();
  function setupCarousel(carousel){
    const track=carousel.querySelector('.award-track');
    const play=carousel.querySelector('.award-play');
    let paused=reduced.matches,hovered=false,dragging=false,timer;
    function advance(direction){
      const step=track.children[1].offsetLeft-track.children[0].offsetLeft;
      const max=track.scrollWidth-track.clientWidth;
      let left=(Math.round(track.scrollLeft/step)+direction)*step;
      if(direction>0 && track.scrollLeft>=max-2)left=0;
      if(direction<0 && track.scrollLeft<=2)left=max;
      track.scrollTo({left,behavior:reduced.matches?'instant':'smooth'});
      schedule();
    }
    function schedule(){
      clearTimeout(timer);
      if(paused || hovered || dragging || document.hidden || !carousel.isConnected || !carousel.getClientRects().length || dialog.open ||
        track.children.length<2 || track.matches(':focus-within') || carousel.querySelector(':focus-visible'))return;
      timer=setTimeout(()=>{if(carousel.isConnected && carousel.getClientRects().length && !dialog.open)advance(1);},4500);
    }
    function pause(value){
      paused=value;
      play.textContent=paused?'Play':'Pause';
      play.setAttribute('aria-label',play.textContent+' award rotation');
      schedule();
    }
    pause(paused);
    play.onclick=()=>pause(!paused);
    carousel.querySelector('.award-prev').onclick=()=>advance(-1);
    carousel.querySelector('.award-next').onclick=()=>advance(1);
    carousel.onpointerenter=e=>{if(e.pointerType==='mouse'){hovered=true;schedule();}};
    carousel.onpointerleave=()=>{hovered=false;schedule();};
    carousel.onfocusin=schedule;
    carousel.onfocusout=()=>queueMicrotask(schedule);
    track.onpointerdown=()=>{dragging=true;schedule();};
    function endDrag(){if(dragging){dragging=false;schedule();}}
    track.onscroll=schedule;
    controls.set(carousel,{schedule,endDrag,pause});
    carousel.querySelector('.award-controls').hidden=false;
    schedule();
  }
  function updateCarousels(fn){
    for(const panel of document.querySelectorAll('.award-carousel')){
      const control=controls.get(panel);
      if(control)fn(control);
    }
  }
  setupCarousel(carousel);
  const schedule=()=>updateCarousels(control=>control.schedule());
  reduced.addEventListener('change',()=>updateCarousels(control=>control.pause(reduced.matches)));
  for(const type of ['pointerup','pointercancel'])window.addEventListener(type,()=>updateCarousels(control=>control.endDrag()));
  document.addEventListener('visibilitychange',schedule);
  dialog.addEventListener('close',schedule);
  document.addEventListener('toggle',e=>{
    if(e.target.matches('.past-game'))controls.get(e.target.querySelector('.award-carousel'))?.schedule();
  },true);
  function renderPlayerAwards(){
    const minimum=currentOnly && tournament?.format==='single'?1:2;
    document.getElementById('award-minimum').textContent=minimum===1?'Single match':'Minimum 2 verified games';
    track.replaceChildren(...steamPlayerAwards(rows,minimum).map(a=>awardCard(a)));
    track.scrollLeft=0;
    schedule();
  }
  function awardCard(award,historyData){
    const card=node('article');
    card.className='award-card'+(award.winners.length?'':' award-pending');
    const stars=node('div');
    stars.className='award-stars';
    stars.setAttribute('aria-hidden','true');
    stars.append('★',node('span','★'),'★');
    const title=node('h3',award.title);
    title.className='award-title';
    const winners=node('div');
    winners.className='award-winner';
    if(award.winners.length>1)winners.classList.add('shared');
    if(award.winners.length>2)winners.classList.add('many');
    for(const winner of award.winners)winners.append(nameButton(winner.id,true,historyData));
    if(award.winners.length>1)winners.append(node('span','Joint winners'));
    if(!award.winners.length){
      const medal=node('span');
      medal.className='award-medal';
      medal.setAttribute('aria-hidden','true');
      const face=node('span','?');
      face.className='steam-portrait';
      medal.append(face);
      winners.append(medal,node('span','Still up for grabs'));
    }
    const metric=node('p');
    metric.className='award-metric';
    if(award.winners.length){
      const [value,...unit]=award.metric.split(' ');
      metric.append(node('strong',value),node('span',unit.join(' ').replace('/game',' per game')));
    }else{
      metric.append(node('strong','—'),node('span',award.metric));
    }
    const rule=node('p',award.rule);
    rule.className='award-rule';
    card.append(stars,title,winners,metric,rule);
    return card;
  }
  function steamImage(hash,large=false){
    if(typeof hash!=='string' || !/^[a-f0-9]{40}$/.test(hash))return null;
    const img=node('img');
    img.alt='';img.referrerPolicy='no-referrer';
    img.src='https://avatars.fastly.steamstatic.com/'+hash+(large?'_full.jpg':'_medium.jpg');
    return img;
  }
  let rosterLoad,expires=0;
  function rosterData(){
    if(!rosterLoad || Date.now()>=expires){
      expires=Date.now()+60000;
      rosterLoad=load();
    }
    return rosterLoad;
  }
  function historyGame(data,result,map){
    const games=data.games.filter(g=>sameArchiveGame(g,result,map));
    return games.length===1?games[0]:null;
  }
  async function matchAwards(container,result,map,teams,updateTeams){
    let data;
    try{data=await rosterData();}catch{return;}
    const game=historyGame(data,result,map);
    if(!game?.players.length)return;
    if(game.players.some(p=>p.backfilled))updateTeams?.(game.players,data.players);
    if(container.dataset.awardCount===String(game.players.length))return;
    container.querySelector('.award-carousel')?.remove();
    container.dataset.awardCount=String(game.players.length);
    const panel=template.cloneNode(true);
    const suffix='-match-'+(++matchNumber);
    for(const el of [panel,...panel.querySelectorAll('[id]')])el.id+=suffix;
    const title=panel.querySelector('h2');
    title.textContent='Match bragging rights';
    panel.setAttribute('aria-labelledby',title.id);
    panel.querySelector('.section-heading span').textContent='Verified Steam players';
    const list=panel.querySelector('.award-track');
    for(const button of panel.querySelectorAll('button'))button.setAttribute('aria-controls',list.id);
    const awards=matchHonours(data.players,game);
    const mvp=awards[0];
    const {kills,deaths}=mvp.winners[0];
    const kd=deaths?(kills/deaths).toFixed(2):kills?'∞':'0.00';
    const ids=new Set(mvp.winners.map(p=>p.id));
    const sides=new Set(game.players.filter(p=>ids.has(p.id)).map(p=>teams[p.side]));
    mvp.metric=kills+(kills===1?' kill':' kills');
    mvp.rule=[...sides].join(' / ')+' · '+kd+' K/D';
    list.append(...awards.map(a=>awardCard(a,data)));
    container.prepend(panel);
    setupCarousel(panel);
  }
  async function rosterPortrait(id,fallback,history){
    try{
      const data=await rosterData();
      if(history?.stats){
        const {result,map,side,stats}=history;
        const game=historyGame(data,result,map);
        if(!game)return;
        const players=game.players.filter(p=>p.side===side && (!id || p.id===id) &&
          p.kills===stats.kills && p.assists===stats.assists && p.deaths===stats.deaths);
        if(players.length!==1)return;
        id=players[0].id;
        history.showStats(players[0]);
      }
      if(history && Object.hasOwn(data.players,id)){
        const button=node('button');
        button.type='button';
        button.className='history-player';
        button.setAttribute('aria-haspopup','dialog');
        button.onclick=()=>showProfile(id,data);
        button.append(...history.label.childNodes);
        history.label.replaceWith(button);
      }
      const img=steamImage(data.avatars?.[id]);
      if(!img)return;
      img.className='roster-portrait roster-steam';
      await img.decode();
      fallback.replaceWith(img);
    }catch{
      // Keep the local portrait if either the directory or Steam is unavailable.
    }
  }
  function portrait(id,data=archive,large=false){
    const hash=data.avatars?.[id];
    const face=node('span',Array.from(data.players[id]||'?')[0].toUpperCase());
    face.className='steam-portrait';
    face.setAttribute('aria-hidden','true');
    const img=steamImage(hash,large);
    if(img){
      img.loading='lazy';
      img.onerror=()=>img.remove();
      face.append(img);
    }
    return face;
  }
  function nameButton(id,award=false,historyData){
    const data=historyData || archive;
    const button=node('button');
    const face=portrait(id,data,award);
    if(award){
      const medal=node('span');
      medal.className='award-medal';
      medal.append(face);
      button.append(medal);
    }else button.append(face);
    button.append(node('span',data.players[id]||'Unknown'));
    button.type='button';button.className='custom-player';
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=()=>showProfile(id,historyData);
    return button;
  }
  function ratio(k,d){return d?(k/d).toFixed(2):'—';}
  function profileAwards(counts){
    const section=node('section');
    section.className='profile-awards';
    const heading=node('h3','Bragging rights');
    section.append(heading);
    if(!counts.length){
      section.append(node('p','No match awards yet.'));
      return section;
    }
    const total=counts.reduce((sum,[,count])=>sum+count,0);
    heading.append(node('span',total+(total===1?' award':' awards')));
    const list=node('ul');
    for(const [title,count] of counts){
      const item=node('li');
      const star=node('span','★');
      star.setAttribute('aria-hidden','true');
      item.append(star,node('span',title),node('strong','×'+count));
      list.append(item);
    }
    section.append(list,node('small','Shared awards count once for each winner.'));
    return section;
  }
  function playerTrend(games){
    const section=node('div');
    if(games.length<2)return section;
    const recent=[...games].sort((a,b)=>Date.parse(a.game.date)-Date.parse(b.game.date)).slice(-20);
    const last=recent.length-1;
    const top=Math.max(10,Math.ceil(Math.max(...recent.flatMap(r=>[r.player.kills,r.player.deaths]))/10)*10);
    const x=i=>36+544*i/last,y=n=>152-134*n/top;
    function svg(tag,attrs){
      const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [key,val] of Object.entries(attrs))el.setAttribute(key,val);
      return el;
    }
    const plot=svg('svg',{viewBox:'0 0 600 166','aria-hidden':true});
    for(const v of [0,top/2,top]){
      const label=svg('text',{x:26,y:y(v)+5,'text-anchor':'end',fill:'var(--muted)','font-size':16});
      label.textContent=v;
      plot.append(label,svg('line',{x1:36,x2:580,y1:y(v),y2:y(v),stroke:'var(--border)'}));
    }
    const marker=svg('line',{y1:10,y2:154,stroke:'var(--muted)','stroke-dasharray':'4 4'});
    plot.append(marker);
    for(const [metric,color] of [['deaths','var(--blue)'],['kills','var(--accent)']]){
      const points=recent.map((r,i)=>[x(i),y(r.player[metric])]);
      plot.append(svg('polyline',{points:points.join(' '),stroke:color,'stroke-width':3,fill:'none','stroke-linejoin':'round'}));
      for(const [cx,cy] of points)plot.append(svg('circle',{cx,cy,r:4,fill:color,stroke:'var(--bg)'}));
    }
    const readout=node('div'),slider=node('input');
    slider.type='range';slider.min=0;slider.max=last;slider.value=last;
    slider.setAttribute('aria-label','Inspect a recent match');
    function inspect(i){
      const {game,player,scores,outcome}=recent[i];
      marker.setAttribute('x1',x(i));marker.setAttribute('x2',x(i));
      slider.value=i;
      const date=new Date(game.date).toLocaleDateString('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short'});
      const details=date+' · '+game.map+' · '+outcome+' '+scores.join('–');
      readout.replaceChildren(node('span',details),node('strong',player.kills+' kills'),node('strong',player.deaths+' deaths'));
      slider.setAttribute('aria-valuetext',details+', '+player.kills+' kills, '+player.deaths+' deaths');
    }
    slider.oninput=()=>inspect(slider.valueAsNumber);
    plot.onpointermove=plot.onclick=e=>{
      const pos=(e.clientX-plot.getBoundingClientRect().left)/plot.getBoundingClientRect().width;
      inspect(Math.max(0,Math.min(last,Math.round((600*pos-36)*last/544))));
    };
    section.className='player-trend';
    section.append(node('h3','Kills vs deaths · Last '+recent.length+' games'),readout,plot,slider);
    inspect(last);
    return section;
  }
  function profileMatches(games){
    const grid=table(['Date','Map','Result','K','D','A'],games.map(({game,player,scores,outcome})=>
      [new Date(game.date).toLocaleDateString(),game.map,outcome+' · '+scores.join('–'),player.kills,player.deaths,player.assists]));
    grid.querySelectorAll('tbody tr').forEach((row,index)=>{
      const {game}=games[index];
      if(!openHistoryMatch || !profileMatchTarget(tournament,game))return;
      const link=node('button',game.map+' →');
      link.type='button';
      link.setAttribute('aria-label','View player scores for '+game.map+' on '+new Date(game.date).toLocaleString('en-GB'));
      row.className='profile-match';
      row.cells[1].replaceChildren(link);
      row.onclick=()=>{
        const target=profileMatchTarget(tournament,game);
        if(!target)return;
        dialog.close();
        openHistoryMatch(target);
      };
    });
    return grid;
  }
  function showProfile(id,historyData){
    const data=historyData || archive;
    const row=(historyData?customTotals(data):rows).find(r=>r.id===id);
    if(!row)return;
    selected=historyData?null:id;
    const {games,maps}=customProfile(data,id);
    const title=node('h2',row.name);
    title.prepend(portrait(id,data));
    title.id='custom-profile-name';
    content.replaceChildren(title,node('p',!historyData && currentOnly?'Current tournament':'All-time player records'));
    const honours=profileAwards(playerHonours(data.players,games,id));
    if(!games.length)content.append(node('p','No completed custom games yet.'),honours);
    else{
      const stats=node('div');stats.className='custom-metrics';
      for(const [label,value] of [['Games',row.games],['Win rate',Math.round(row.wins/row.games*100)+'%'],['K/D',ratio(row.kills,row.deaths)],['K / D / A',[row.kills,row.deaths,row.assists].join(' / ')]]){
        const metric=node('div');metric.append(node('span',label),node('strong',value));stats.append(metric);
      }
      const averages=node('div');averages.className='custom-metrics custom-averages';
      for(const {key,label,value,count} of customAverages(games)){
        const metric=node('div');
        metric.append(node('span',label),node('strong',formatCustomStat(key,value,true)));
        if(count && count<games.length)metric.append(node('small',count+' of '+games.length+' games'));
        averages.append(metric);
      }
      content.append(stats,node('p',row.wins+' wins · '+(row.games-row.wins-row.draws)+' losses · '+row.draws+' draws'),
        playerTrend(games),honours,node('h3','Per-game averages'),averages,
        node('p','Each game counts equally. A dash means no data. Missing stats are excluded from that average.'),
        node('h3','Maps'),table(['Map','Games','Wins','K/D'],maps.map(m=>[m.name,m.games,m.wins,ratio(m.kills,m.deaths)])),
        node('h3','Match history'),profileMatches(games));
    }
    if(!dialog.open){dialog.showModal();dialog.scrollTop=0;}
  }
  function renderPlayers(){
    const filtered=rows.filter(r=>r.name.toLowerCase().includes(search.value.trim().toLowerCase()));
    document.getElementById('custom-career').replaceChildren(filtered.length?
      table(['Steam player','Played','Wins','Draws','Losses','Kills','Deaths','Assists','K/D'],filtered.map(r=>[nameButton(r.id),r.games,r.wins,r.draws,r.games-r.wins-r.draws,r.kills,r.deaths,r.assists,ratio(r.kills,r.deaths)])):
      node('p',rows.length?'No matching Steam players.':currentOnly?'No verified results for the current tournament yet.':'Link Steam here or check in through Discord to appear here.'));
  }
  search.addEventListener('input',renderPlayers);
  async function load(){
    const response=await fetch(config.content+'/rest/v1/rpc/cs_archive',{method:'POST',headers:{apikey:config.dataset.key,'Content-Type':'application/json'},body:'{}',cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Cannot load verified Steam players. Check the Supabase configuration.');
    const data=await response.json();
    for(const game of data.games)game.players=game.players.filter(p=>Object.hasOwn(data.players,p.id));
    return data;
  }
  async function refresh(){
    try{
      const data=await load(),key=JSON.stringify(data);
      if(key!==last){source=data;renderPeriod();last=key;}
      else updateStatus();
    }catch{status.textContent='Archive unavailable. Retrying in one minute.';}
  }
  function updateStatus(){
    status.textContent=rows.length+' Steam player'+(rows.length===1?'':'s');
  }
  let chartMap=null,chartMetric='wins';
  function renderCharts(){
    const host=document.getElementById('stats-charts');
    host.hidden=!archive.games.length;
    if(host.hidden)return;
    if(!archive.games.some(g=>g.map===chartMap))chartMap=null;
    const {maps,ranks,scale}=chartData(archive,chartMap,chartMetric);
    function part(tag,cls,text){
      const el=node(tag,text);el.className=cls;return el;
    }
    function control(text,on,action,onGroup='.chart-metrics'){
      const b=part('button','secondary',text);
      b.type='button';b.setAttribute('aria-pressed',String(on));
      b.onclick=()=>{
        action();renderCharts();
        host.querySelector(onGroup+' [aria-pressed=true]')?.focus({preventScroll:true});
      };
      return b;
    }
    const left=part('div','chart-panel'),right=part('div','chart-panel');
    const title=part('div','section-heading');
    title.append(node('h2','Maps played'),node('span',archive.games.length+' games'));
    const options=part('div','chart-maps');
    const pick=map=>()=>{chartMap=map;};
    options.append(control('All maps',!chartMap,pick(null),'.chart-maps'));
    for(const [map,count] of maps){
      const b=control('',map===chartMap,pick(map),'.chart-maps');
      b.classList.add('map-bar');
      setMapBackdrop(b,map);
      b.style.setProperty('--share',100*count/maps[0][1]+'%');
      b.append(node('span',map),node('strong',count));
      b.setAttribute('aria-label',map+', '+count+(count===1?' game':' games'));
      options.append(b);
    }
    left.append(title,options);
    const heading=part('div','section-heading');
    heading.append(node('h2','Player comparison'),node('span',chartMap||'All maps'));
    const metrics=part('div','chart-metrics');
    const labels={wins:'Wins',rate:'Win %',kd:'K/D',kills:'Kills / game',adr:'ADR'};
    for(const [key,text] of Object.entries(labels))metrics.append(control(text,key===chartMetric,()=>{chartMetric=key;}));
    right.append(heading,metrics);
    const legend=part('div','chart-key');
    legend.append(node('span','Player · Games'),node('span',labels[chartMetric]),node('span','Last 10 →'));
    right.append(legend);
    for(const p of ranks){
      const line=part('div','chart-player'),identity=part('div','chart-id');
      identity.append(nameButton(p.id),node('small',p.games));
      const track=part('div','chart-track'),fill=part('i','chart-fill');
      fill.style.width=(p.value||0)*100/scale+'%';
      fill.hidden=!p.value;
      const value=p.value===null?'—':p.value.toFixed(chartMetric==='wins'?0:chartMetric==='kd'?2:1)+(chartMetric==='rate'?'%':'');
      track.append(fill,node('strong',value));
      const strip=part('div','chart-form');
      for(const {game,side,outcome} of p.form){
        const mark=part('span','form-'+outcome,outcome);
        mark.title=game.map+' · '+new Date(game.date).toLocaleDateString('en-GB',{timeZone:'Europe/London'})+' · '+game.scores[side]+'–'+game.scores[1-side];
        strip.append(mark);
      }
      line.append(identity,track,strip);right.append(line);
    }
    right.append(part('p','rules','Last 10 results, newest on the right. W = win, L = loss, D = draw. Hover for map and score.'));
    host.replaceChildren(left,right);
  }
  function renderPeriod(){
      if(!source)return;
      const data=currentOnly?tournamentArchive(source,tournament):source;
      archive=data;rows=customTotals(data);updateStatus();renderPlayerAwards();renderPlayers();renderCharts();
      if(dialog.open && selected){
        if(rows.some(row=>row.id===selected))showProfile(selected);
        else dialog.close();
      }
  }
  if(!root.hidden)refresh();
  new MutationObserver(()=>{schedule();if(!root.hidden)refresh();}).observe(root,{attributes:true,attributeFilter:['hidden']});
  setInterval(()=>{if(!root.hidden&&!document.hidden)refresh();},60000);
  async function start(data,match,state){
    if(!match.map)throw Error('Choose a map before starting custom tracking.');
    if(data.customSession)throw Error('Stop the tracked fixture before starting another.');
    const {players}=await load();
    const teams=match.ids.map(id=>state.teams.get(id).players);
    const next=structuredClone(data);
    const updates=[];
    const ids=teams.map(team=>team.map(p=>{
      if(p.guest || (data.discordEventId && data.verifiedRoster?.[p.name]===null))return null;
      const fixed=Object.hasOwn(data.verifiedRoster||{},p.name)?data.verifiedRoster[p.name]:null;
      const matches=Object.keys(players).filter(id=>players[id]===p.name);
      if(fixed && Object.hasOwn(players,fixed)){
        if(players[fixed]!==p.name)updates.push({slot:p.id,old:p.name,name:players[fixed],id:fixed});
        return fixed;
      }
      if(data.discordEventId || matches.length!==1)throw Error('Verify '+p.name+' via Discord and republish the roster. Custom draws require unique current Steam names.');
      return matches[0];
    }));
    const tracked=ids.flat().filter(Boolean);
    if(!tracked.length)throw Error('All players are guests. Enter the team score manually.');
    if(new Set(tracked).size!==tracked.length)throw Error('A Steam player can only play once per game.');
    for(const update of updates)delete next.verifiedRoster[update.old];
    for(const update of updates){
      next.teams.flatMap(t=>t.players).find(p=>p.id===update.slot).name=update.name;
      Object.defineProperty(next.verifiedRoster,update.name,{value:update.id,enumerable:true,configurable:true,writable:true});
    }
    next.activeMatchId=match.id;
    next.customSession={id:crypto.randomUUID(),at:new Date().toISOString(),fixture:match.id,map:match.map,ids,slots:teams.map(t=>t.map(p=>p.id))};
    return next;
  }
  return {start,rosterPortrait,setTournament,matchAwards};
})();
