(async()=>{
  const el=id=>document.getElementById(id);
  try{
    const {clientId,brand}=await (await fetch('config')).json();
    el('waiting-tournament-name').textContent=brand;
    const sdk=new DiscordActivity.DiscordSDK(clientId);
    await sdk.ready();
    let last='',frame=0;
    function render(state,serverTime){
      el('title').textContent=state.title;
      const waiting=state.phase==='waiting';
      el('waiting-screen').open=waiting;
      document.querySelector('main').hidden=waiting;
      const spin=state.spin,mode=spin?.mode || state.preview?.mode;
      el('teams').replaceChildren(...state.teams.map(team=>{
        const card=document.createElement('section'),heading=document.createElement('h2'),list=document.createElement('ul');
        heading.textContent=team.name;card.append(heading,list);
        for(const player of team.players){const row=document.createElement('li');row.textContent=player;list.append(row);}
        return card;
      }));
      cancelAnimationFrame(frame);
      el('wheel').hidden=el('pointer').hidden=mode!=='wheel';
      el('case-reel').hidden=mode!=='case';
      el('status').textContent=state.phase==='waiting'?'Waiting for tournament to start':state.phase==='published'?'Teams published':'Team creation in progress';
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
        else el('status').textContent='Selected · '+spin.names[spin.index];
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
      }catch(error){last='';el('status').textContent=error.message;}
      setTimeout(poll,350);
    }
    await poll();
  }catch{el('status').textContent='Could not connect. Rejoin the watch party in Discord.';}
})();
