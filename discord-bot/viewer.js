(async()=>{
  const el=id=>document.getElementById(id);
  try{
    const {clientId,brand}=await (await fetch('config')).json();
    el('waiting-tournament-name').textContent=brand;
    const sdk=new DiscordActivity.DiscordSDK(clientId);
    await sdk.ready();
    let last='',frame=0,redraw=null,blocked=false;
    const images=new Map(),audio=el('watch-music'),enable=el('enable-music');
    let muted=false,hostPlaying=false;
    try{muted=localStorage.getItem('watch-music-muted')==='yes';}catch{}
    function updateMusicButton(){
      audio.muted=muted;
      enable.hidden=false;
      enable.textContent=muted?'Unmute music':blocked && hostPlaying?'Enable music':'Mute music';
      enable.setAttribute('aria-pressed',String(muted));
    }
    updateMusicButton();
    enable.onclick=async()=>{
      if(muted || !blocked || !hostPlaying)muted=!muted;
      try{localStorage.setItem('watch-music-muted',muted?'yes':'no');}catch{}
      updateMusicButton();
      if(muted)audio.pause();
      else if(hostPlaying){try{await audio.play();blocked=false;}catch{blocked=true;}updateMusicButton();}
    };
    function syncMusic(music,now){
      hostPlaying=Boolean(music?.playing);updateMusicButton();
      if(muted || !hostPlaying){audio.pause();return;}
      audio.volume=music.volume;
      const position=music.position+Math.max(0,now-music.at)/1000;
      if(Number.isFinite(audio.duration) && audio.duration>0 && Math.abs(audio.currentTime-position%audio.duration)>1)audio.currentTime=position%audio.duration;
      if(blocked)return;
      if(audio.paused)audio.play().catch(()=>{blocked=true;updateMusicButton();});
    }
    const soundButton=el('draw-sound');
    let context=null,effectsMuted=false,lastSpin=null,lastCaptain=null;
    try{effectsMuted=localStorage.getItem('watch-effects-muted')==='yes';}catch{}
    function soundLabel(){
      soundButton.textContent=effectsMuted?'Unmute draw sounds':context?.state==='running'?'Mute draw sounds':'Enable draw sounds';
    }
    function unlockEffects(){
      if(effectsMuted)return;
      const Audio=window.AudioContext || window.webkitAudioContext;
      if(!Audio)return;
      context ||= new Audio();
      context.onstatechange=soundLabel;
      if(context.state!=='running')context.resume().then(soundLabel).catch(soundLabel);
      soundLabel();
    }
    soundButton.onclick=()=>{
      effectsMuted=!effectsMuted && context?.state==='running';
      try{localStorage.setItem('watch-effects-muted',effectsMuted?'yes':'no');}catch{}
      if(!effectsMuted)unlockEffects();
      soundLabel();
    };
    document.addEventListener('click',event=>{if(event.target!==soundButton)unlockEffects();});
    unlockEffects();
    soundLabel();
    function tone(hz,seconds){
      if(effectsMuted || context?.state!=='running')return;
      const oscillator=context.createOscillator(),gain=context.createGain(),now=context.currentTime;
      oscillator.frequency.value=hz;
      gain.gain.setValueAtTime(.045,now);
      gain.gain.exponentialRampToValueAtTime(.001,now+seconds);
      oscillator.connect(gain);gain.connect(context.destination);
      oscillator.start(now);oscillator.stop(now+seconds);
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
      const rivalry=state.phase==='drawing' && !state.map && state.detail?.rivalryView;
      el('live-draw-watch').hidden=waiting || published || Boolean(rivalry);
      el('rivalry-watch').hidden=!rivalry;
      const panels=state.detail?.panels || {};
      const setupPanel=el('watch-setup-panel');
      setupPanel.hidden=!(state.phase==='drawing' && panels.setup);
      if(!setupPanel.hidden){
        cancelAnimationFrame(frame);el('published-watch').hidden=true;el('live-draw-watch').hidden=true;
        setupPanel.querySelector('p').textContent=panels.summary || '';
        setupPanel.querySelector('input').value=state.detail.label;
        setupPanel.querySelector('.draw-layout').replaceChildren(WatchPanel.display(panels.setup));
        return;
      }
      const enteringPublished=published && el('published-watch').hidden;
      el('published-watch').hidden=!published;
      document.body.classList.toggle('viewing-match',published);
      document.body.classList.toggle('has-match-broadcast',published);
      if(rivalry){
        cancelAnimationFrame(frame);
        el('watch-summary').textContent=rivalry.summary;
        const root=el('watch-rivals');root.replaceChildren();
        if(rivalry.revealing){
          root.append(node('p','rules',rivalry.status));
          const board=node('div','roster-reveal-board','');
          for(const team of state.teams){
            const card=node('section','roster-reveal-team',''),list=node('ol','','');
            team.players.forEach(player=>list.append(node('li','player-arrives',player)));
            card.append(node('h4','',team.name),list);board.append(card);
          }
          root.append(board);
        }else{
          root.append(node('p','rules','Pair players you want on opposite teams. Unpaired players fill the remaining slots at random.'));
          const builder=node('div','rivalry-builder','');
          ['First rival','Second rival'].forEach((label,i)=>{
            const field=node('label','',label),select=node('select','','');select.disabled=true;
            select.append(node('option','',rivalry.picks[i] || 'Choose a player'));field.append(select);builder.append(field);
          });
          const list=node('ul','rivalry-pairs','');
          for(const pair of rivalry.pairs){const row=node('li','','');row.append(node('strong','',pair));list.append(row);}
          root.append(builder,list);
        }
        return;
      }
      if(published){
        cancelAnimationFrame(frame);el('published-title').textContent=state.title;const root=el('bracket');root.replaceChildren();
        const teams=new Map(state.teams.map((t,i)=>[i,{name:t.name,players:t.players.map((name,p)=>({id:i+'-'+p,name}))}]));
        const m=state.match;
        if(m){renderPublishedSquads(root,{teamSize:m.size,activeMatchId:m.status==='Playing now'?'live':null},{id:'live',ids:m.order,map:m.map,result:m.scores?{scores:m.scores}:null,winner:m.winner},teams);}
        else{const grid=element('div','single-match-squads');for(const team of teams.values()){const card=element('article','single-squad'),head=element('div','single-squad-heading'),roster=element('ol','single-squad-players');head.append(element('h3','',team.name));team.players.forEach(p=>roster.append(element('li','',p.name)));card.append(head,roster);grid.append(card);}root.append(grid);}
        if(enteringPublished)animatePublishedMatch(el('published-watch'));
        return;
      }
      const map=state.map,spin=map?.selected?null:state.spin,mode=spin?.mode || (map && (!state.preview?.names.length || map.selected)?null:state.preview?.mode);
      el('draw-stage').classList.toggle('map-selection-stage',!!map);
      document.querySelector('.draw-stage-toolbar>span').textContent=map?'MAP SELECTION':state.detail?.label || 'LIVE TEAM DRAW';
      const picked=state.teams.reduce((count,team)=>count+team.players.length,0);
      const total=state.detail?.total ?? (picked+(map?0:(state.preview?.names.length || 0)));
      const size=state.detail?.size ?? (state.teams.length?Math.ceil(total/state.teams.length):0);
      function node(tag,cls,text){
        const result=document.createElement(tag);result.className=cls;result.textContent=text;return result;
      }
      const captain=map?null:state.detail?.captainView;
      el('spectator-captains').hidden=!captain;
      document.querySelector('.wheel-panel').hidden=Boolean(captain);
      el('draw-stage').classList.toggle('captain-style',Boolean(captain));
      if(captain){
        el('watch-captain-names').replaceChildren(...captain.names.map((name,i)=>node('span','eyebrow','Team 0'+(i+1)+' captain · '+(name||'Choosing')+'  ')));
        el('watch-captain-status').textContent=(state.detail.notes[0]||'').replace(' Click a case on behalf of the captain.','');
        el('watch-cases').replaceChildren(...captain.cases.map((item,i)=>{
          const card=node('div','captain-case'+(item.player?' case-opened':'')+(item.opening?' case-opening':''),'');
          const img=node('img','captain-case-art','');img.src='assets/images/csgo-chroma-2-case.png';img.alt='';
          card.append(img,node('span','case-number','CASE '+String(i+1).padStart(2,'0')));
          if(item.player)card.append(node('strong','',item.player),node('small','',item.team));
          return card;
        }));
      }
      el('draw-teams').replaceChildren(...state.teams.map((team,index)=>{
        const card=node('div','draw-team',''),heading=node('label','','');
        card.style.setProperty('--team-colour',drawCanvasColours[index%drawCanvasColours.length]);
        const name=document.createElement('input');name.value=team.name;name.readOnly=true;name.tabIndex=-1;name.setAttribute('aria-label',team.name);
        if(captain && state.teams.length===2){heading.classList.add('draft-faction-heading');heading.append(factionLogo(index));card.classList.toggle('on-the-clock',captain.turn===index);}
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
      if(panels.roster)el('draw-teams').replaceChildren(...Array.from(WatchPanel.display(panels.roster).childNodes));
      const wheelPanel=document.querySelector('.wheel-panel'),roster=document.querySelector('.draw-roster');
      for(const [id,record] of [['watch-map-method',panels.method],['watch-map-panel',panels.maps]]){
        const target=el(id);target.hidden=!record;
        if(record){const panel=WatchPanel.display(record);target.className=panel.className;target.replaceChildren(...panel.childNodes);}else{target.className="";target.replaceChildren();}
      }
      if(map){el('watch-map-method').before(roster);el('watch-map-panel').after(wheelPanel);wheelPanel.hidden=!mode && !map.selected;}
      else if(!captain)roster.before(wheelPanel);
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
      const selectedMap=map?.selected;
      el('draw-stage').classList.toggle('map-result-selected',Boolean(selectedMap));
      el('draw-stage').classList.toggle('map-veto',map?.method==='veto');
      el('player-reveal').hidden=Boolean(map && !selectedMap);
      setMapBackdrop(el('player-reveal'),selectedMap);
      if(map){
        el('reveal-avatar').textContent='MAP';
        el('reveal-label').textContent=map.selected?'SELECTED MAP':spin?'MAP DRAW IN PROGRESS':'MAP SELECTION';
        const method={veto:'Teams are banning maps',duel:'Discord map duel','player-vote':'Discord player vote'}[map.method];
        el('reveal-name').textContent=map.selected || (spin?'Selecting a map…':method || (mode?'Ready to select a map':'Waiting for map selection method'));
        if(mapImageUrl(selectedMap))el('reveal-name').replaceChildren(glitchLabel(selectedMap));
        el('draw-announcement').textContent=map.bans.length?'Banned: '+map.bans.join(', '):'';
       }else{
        el('draw-announcement').textContent='';
        if(!mode && state.detail){
          el('reveal-label').textContent=state.detail.label;
          el('reveal-name').textContent=({rivalry:'Rivalry Draw',balanced:'Balanced Reveal',manual:'Manual team assignments',captains:'Captain case draft',random:'Assigning teams'})[state.detail.method] || state.detail.label;
          el('reveal-avatar').textContent='';
        }
      }
      const details=el('watch-method-details');details.replaceChildren();details.hidden=Boolean(captain || panels.maps) || !state.detail?.notes.length;
      if(state.detail?.notes.length){
        const lines=state.detail.notes.map(line=>node('div','',line));
        details.append(...lines);
      }
      const opened=captain?.cases.map(item=>item.player || (item.opening?'opening':''));
      if(opened && lastCaptain && opened.length===lastCaptain.length){
        opened.forEach((value,i)=>{if(value && value!==lastCaptain[i])tone(value==='opening'?440:1046,value==='opening'?.15:.24);});
      }
      lastCaptain=opened;
      if(!spin){
        if(map?.selected && lastSpin?.map && lastSpin.winner===map.selected && !lastSpin.done){
          tone(1046,.24);lastSpin.done=true;
        }
        lastSpin=null;
        if(mode && state.preview){redraw=()=>renderDrawCanvas({mapWheel:!!map,mapPick:!!map,paintMapWheelSlice:mapSlice,wheel:el('wheel'),reel:el('case-reel'),mode,names:state.preview.names.map(name=>({name})),angle:0,highlight:-1});redraw();}
        return;
      }
      const received=performance.now(),names=spin.names.map(name=>({name})),target=3240-(spin.index+.5)*360/names.length;
      if(lastSpin?.id!==spin.started){
        lastSpin={id:spin.started,map:!!map,winner:spin.names[spin.index],highlight:-1,tick:0,
          done:serverTime>spin.started+spin.duration+500};
      }
      function paint(){
        const elapsed=serverTime-spin.started+performance.now()-received;
        const fraction=spin.duration?Math.max(0,Math.min(1,elapsed/spin.duration)):1;
        const angle=target*(1-(1-fraction)**4);
        const highlight=fraction===1?spin.index:Math.floor(((360-angle%360)%360)/360*names.length)%names.length;
        renderDrawCanvas({mapWheel:!!map,mapPick:!!map,paintMapWheelSlice:mapSlice,wheel:el('wheel'),reel:el('case-reel'),mode:spin.mode,names,angle,highlight});
        if(fraction<1 && highlight!==lastSpin.highlight && (map || performance.now()-lastSpin.tick>65)){
          tone(850,map ? .035 : .025);lastSpin.tick=performance.now();
        }
        lastSpin.highlight=highlight;
        if(fraction===1 && !lastSpin.done){
          const complete=map || (size===5 ? spin.names.length<=total/size : (total-spin.names.length+1)%size===0);
          tone(complete?1046:784,.24);lastSpin.done=true;
        }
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
