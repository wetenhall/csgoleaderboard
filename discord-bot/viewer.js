(async()=>{
  const el=id=>document.getElementById(id);
  try{
    const {clientId,brand}=await (await fetch('config')).json();
    el('waiting-tournament-name').textContent=brand;
    const sdk=new DiscordActivity.DiscordSDK(clientId);
    await sdk.ready();
    let last='',frame=0,redraw=null,blocked=false;
    const images=new Map(),audio=el('watch-music'),enable=el('enable-music');
    enable.onclick=async()=>{try{await audio.play();blocked=false;enable.hidden=true;}catch{enable.hidden=false;}};
    function syncMusic(music,now){
      if(!music?.playing){audio.pause();enable.hidden=true;return;}
      audio.volume=music.volume;
      const position=music.position+Math.max(0,now-music.at)/1000;
      if(Number.isFinite(audio.duration) && audio.duration>0 && Math.abs(audio.currentTime-position%audio.duration)>1)audio.currentTime=position%audio.duration;
      if(blocked){enable.hidden=false;return;}
      if(audio.paused)audio.play().catch(()=>{blocked=true;enable.hidden=false;});
    }
    function mapSlice(ctx,name,mid,angle,count,active){
      const url=mapImageUrl(name);
      if(url && !images.has(url)){const img=new Image();images.set(url,img);img.onload=()=>redraw?.();img.src=url;}
      const img=images.get(url);drawMapSlice(ctx,name,mid,angle,count,active,img?.naturalWidth?img:null);
    }
    function render(state,serverTime){
      el('connection-error').hidden=true;
      redraw=null;
      const waiting=state.phase==='waiting';
      el('waiting-screen').open=waiting;
      const published=state.phase==='published';
      el('live-draw-watch').hidden=waiting || published;
      const enteringPublished=published && el('published-watch').hidden;
      el('published-watch').hidden=!published;
      document.body.classList.toggle('viewing-match',published);
      document.body.classList.toggle('has-match-broadcast',published);
      if(published){
        cancelAnimationFrame(frame);el('published-title').textContent=state.title;const root=el('bracket');root.replaceChildren();
        const teams=new Map(state.teams.map((t,i)=>[i,{name:t.name,players:t.players.map((name,p)=>({id:i+'-'+p,name}))}]));
        const m=state.match;
        if(m){renderPublishedSquads(root,{teamSize:m.size,activeMatchId:m.status==='Playing now'?'live':null},{id:'live',ids:m.order,map:m.map,result:m.scores?{scores:m.scores}:null,winner:m.winner},teams);}
        else{const grid=element('div','single-match-squads');for(const team of teams.values()){const card=element('article','single-squad'),head=element('div','single-squad-heading'),roster=element('ol','single-squad-players');head.append(element('h3','',team.name));team.players.forEach(p=>roster.append(element('li','',p.name)));card.append(head,roster);grid.append(card);}root.append(grid);}
        if(enteringPublished)animatePublishedMatch(el('published-watch'));
        return;
      }
      const map=state.map,spin=state.spin,mode=spin?.mode || (map && (!state.preview?.names.length || map.selected)?null:state.preview?.mode);
      el('draw-stage').classList.toggle('map-selection-stage',!!map);
      document.querySelector('.draw-stage-toolbar>span').textContent=map?'MAP SELECTION':state.detail?.label || 'LIVE TEAM DRAW';
      const picked=state.teams.reduce((count,team)=>count+team.players.length,0);
      const total=state.detail?.total ?? (picked+(map?0:(state.preview?.names.length || 0)));
      const size=state.detail?.size ?? (state.teams.length?Math.ceil(total/state.teams.length):0);
      function node(tag,cls,text){
        const result=document.createElement(tag);result.className=cls;result.textContent=text;return result;
      }
      el('draw-teams').replaceChildren(...state.teams.map((team,index)=>{
        const card=node('div','draw-team',''),heading=node('label','','');
        card.style.setProperty('--team-colour',drawCanvasColours[index%drawCanvasColours.length]);
        const name=document.createElement('input');name.value=team.name;name.readOnly=true;name.tabIndex=-1;name.setAttribute('aria-label',team.name);
        heading.append(name);card.append(heading);
        const slots=state.phase==='published'?team.players.length:Math.max(team.players.length,size);
        for(let i=0;i<slots;i++){
          const player=team.players[i],slot=node('div','draft-slot'+(player?' filled':''),'');
          slot.append(node('span','slot-avatar',player?initials(player):String(i+1)),node('span','',player || 'Awaiting player'));
          card.append(slot);
        }
        const complete=slots>0 && slots===team.players.length;
        card.classList.toggle('team-complete',complete);
        card.append(node('p','team-state',complete?'TEAM COMPLETE':team.players.length+' / '+slots+' PLAYERS'));
        return card;
      }));
      el('draw-progress').max=Math.max(1,total);el('draw-progress').value=picked;
      el('draw-progress-label').textContent=picked+' of '+total+' players selected';
      cancelAnimationFrame(frame);
      document.querySelector('.wheel-wrap').hidden=mode!=='wheel';
      el('case-reel-wrap').hidden=mode!=='case';
      el('draw-stage').classList.toggle('case-style',mode==='case');
      el('player-reveal').classList.remove('revealed');
      el('reveal-avatar').textContent='?';
      el('reveal-label').textContent=spin?'DRAFT IN PROGRESS':'NEXT RECRUIT';
      el('reveal-name').textContent=state.phase==='published'?'Teams published':spin?'Selecting a player…':'Who’s joining your team?';
      if(map){
        el('reveal-avatar').textContent='MAP';
        el('reveal-label').textContent=map.selected?'SELECTED MAP':spin?'MAP DRAW IN PROGRESS':'MAP SELECTION';
        const method={veto:'Teams are banning maps',duel:'Discord map duel','player-vote':'Discord player vote'}[map.method];
        el('reveal-name').textContent=map.selected || (spin?'Selecting a map…':method || (mode?'Ready to select a map':'Waiting for map selection method'));
        el('draw-announcement').textContent=map.bans.length?'Banned: '+map.bans.join(', '):'';
       }else{
        el('draw-announcement').textContent='';
        if(!mode && state.detail){
          el('reveal-label').textContent=state.detail.label;
          el('reveal-name').textContent=({rivalry:'Rivalry Draw',balanced:'Balanced Reveal',manual:'Manual team assignments',captains:'Captain case draft',random:'Assigning teams'})[state.detail.method] || state.detail.label;
          el('reveal-avatar').textContent='';
        }
      }
      const details=el('watch-method-details');details.replaceChildren();details.hidden=!state.detail?.notes.length;
      if(state.detail?.notes.length){
        const lines=state.detail.notes.map(line=>node('div','',line));
        details.append(...lines);
      }
      if(!spin){
        if(mode && state.preview){redraw=()=>renderDrawCanvas({mapWheel:!!map,mapPick:!!map,paintMapWheelSlice:mapSlice,wheel:el('wheel'),reel:el('case-reel'),mode,names:state.preview.names.map(name=>({name})),angle:0,highlight:-1});redraw();}
        return;
      }
      const received=performance.now(),names=spin.names.map(name=>({name})),target=3240-(spin.index+.5)*360/names.length;
      function paint(){
        const elapsed=serverTime-spin.started+performance.now()-received;
        const fraction=spin.duration?Math.max(0,Math.min(1,elapsed/spin.duration)):1;
        const angle=target*(1-(1-fraction)**4);
        const highlight=fraction===1?spin.index:Math.floor(((360-angle%360)%360)/360*names.length)%names.length;
        renderDrawCanvas({mapWheel:!!map,mapPick:!!map,paintMapWheelSlice:mapSlice,wheel:el('wheel'),reel:el('case-reel'),mode:spin.mode,names,angle,highlight});
        if(fraction<1)frame=requestAnimationFrame(paint);
        else {
          const winner=spin.names[spin.index],team=state.teams.find(t=>t.players.includes(winner));
          el('reveal-name').textContent=winner;el('reveal-avatar').textContent=map?'MAP':initials(winner);
          el('reveal-label').textContent=map?'SELECTED MAP':team?'JOINING '+team.name.toUpperCase():'PLAYER SELECTED';
          el('player-reveal').classList.add('revealed');
        }
      }
      paint();
    }
    async function poll(){
      try{
        const start=performance.now();
        const response=await fetch('state?instance='+encodeURIComponent(sdk.instanceId),{cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(!response.ok)throw Error(response.status===404?'Join the watch party from the /cswatch message.':'Reconnecting…');
        const {now,music,...state}=await response.json(),key=JSON.stringify(state);syncMusic(music,now);
        if(key!==last){render(state,now+(performance.now()-start)/2);last=key;}
      }catch(error){last='';el('connection-error').hidden=false;el('connection-error').textContent=error.message;}
      setTimeout(poll,350);
    }
    await poll();
  }catch{el('connection-error').hidden=false;el('connection-error').textContent='Could not connect. Rejoin the watch party in Discord.';}
})();
