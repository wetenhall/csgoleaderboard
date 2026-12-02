(async()=>{
  const el=id=>document.getElementById(id);
  try{
    const {clientId,brand}=await (await fetch('config')).json();
    el('waiting-tournament-name').textContent=brand;
    const sdk=new DiscordActivity.DiscordSDK(clientId);
    await sdk.ready();
    let last='',frame=0;
    function render(state,serverTime){
      el('connection-error').hidden=true;
      const waiting=state.phase==='waiting';
      el('waiting-screen').open=waiting;
      const published=state.phase==='published';
      document.querySelector('main').hidden=waiting || published;
      el('published-watch').hidden=!published;
      document.body.classList.toggle('viewing-match',published);
      document.body.classList.toggle('has-match-broadcast',published);
      if(published){
        cancelAnimationFrame(frame);el('published-title').textContent=state.title;const root=el('bracket');root.replaceChildren();
        const teams=new Map(state.teams.map((t,i)=>[i,{name:t.name,players:t.players.map((name,p)=>({id:i+'-'+p,name}))}]));
        const m=state.match;
        if(m){renderPublishedSquads(root,{teamSize:m.size,activeMatchId:m.status==='Playing now'?'live':null},{id:'live',ids:m.order,map:m.map,result:m.scores?{scores:m.scores}:null,winner:m.winner},teams);}
        else{const grid=element('div','single-match-squads');for(const team of teams.values()){const card=element('article','single-squad'),head=element('div','single-squad-heading'),roster=element('ol','single-squad-players');head.append(element('h3','',team.name));team.players.forEach(p=>roster.append(element('li','',p.name)));card.append(head,roster);grid.append(card);}root.append(grid);}
        return;
      }
      const spin=state.spin,mode=spin?.mode || state.preview?.mode;
      const picked=state.teams.reduce((count,team)=>count+team.players.length,0);
      const total=picked+(state.preview?.names.length || 0);
      const size=state.teams.length?Math.ceil(total/state.teams.length):0;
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
      if(!spin){
        if(state.preview)renderDrawCanvas({wheel:el('wheel'),reel:el('case-reel'),mode,names:state.preview.names.map(name=>({name})),angle:0,highlight:-1});
        return;
      }
      const received=performance.now(),names=spin.names.map(name=>({name})),target=3240-(spin.index+.5)*360/names.length;
      function paint(){
        const elapsed=serverTime-spin.started+performance.now()-received;
        const fraction=spin.duration?Math.max(0,Math.min(1,elapsed/spin.duration)):1;
        const angle=target*(1-(1-fraction)**4);
        const highlight=fraction===1?spin.index:Math.floor(((360-angle%360)%360)/360*names.length)%names.length;
        renderDrawCanvas({wheel:el('wheel'),reel:el('case-reel'),mode:spin.mode,names,angle,highlight});
        if(fraction<1)frame=requestAnimationFrame(paint);
        else {
          const winner=spin.names[spin.index],team=state.teams.find(t=>t.players.includes(winner));
          el('reveal-name').textContent=winner;el('reveal-avatar').textContent=initials(winner);
          el('reveal-label').textContent=team?'JOINING '+team.name.toUpperCase():'PLAYER SELECTED';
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
        const {now,...state}=await response.json(),key=JSON.stringify(state);
        if(key!==last){render(state,now+(performance.now()-start)/2);last=key;}
      }catch(error){last='';el('connection-error').hidden=false;el('connection-error').textContent=error.message;}
      setTimeout(poll,350);
    }
    await poll();
  }catch{el('connection-error').hidden=false;el('connection-error').textContent='Could not connect. Rejoin the watch party in Discord.';}
})();
