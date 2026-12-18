(()=>{
  const byId=id=>document.getElementById(id);
  const dialog=byId('connect-dialog'),panel=byId('connection');
  // The leaderboard has a separate status element outside this dialog.
  const status=dialog?.querySelector?.('[role="status"]')||byId('status');
  const launch=byId('launch'),copy=byId('copy'),command=byId('command');
  let generation=0;
  const query=new URLSearchParams(location.search);
  // Support old standalone pages with no dialog. Never launch an address
  // that needs a private password without the new prompt.
  if(!dialog)return (async()=>{
    try{
      const response=await fetch('tournament.json',{cache:'no-store'});
      if(!response.ok)throw Error('Could not load the match. Please try again.');
      const data=await response.json(),event=query.get('event');
      if((event&&data.discordEventId!==event)||(query.has('draw')&&data.serverSetupAt!==query.get('draw')))
        throw Error('This event is no longer the current match.');
      const server=validServerAddress(data.serverAddress||'');
      if(!server)throw Error('The organiser has not added a server address yet.');
      if(data.serverRequiresPassword)throw Error('Open the current leaderboard to enter the password privately.');
      const value=serverConnectionCommand(data);
      command.textContent=value;
      launch.href='steam://connect/'+server+(data.serverPassword?'/'+encodeURIComponent(data.serverPassword):'');
      copy.onclick=async()=>{try{await navigator.clipboard.writeText(value);status.textContent='Connection command copied.';}catch{status.textContent='Copy the command below.';}};
      status.textContent='Your match server is '+server;
      panel.hidden=false;
      if(query.get('autoconnect')==='1')location.href=launch.href;
    }catch(error){status.textContent=error.message;}
  })();
  const label=document.createElement('label'),input=document.createElement('input');
  label.textContent='Password or full connect command from #private-matches';
  input.type='password';
  input.autocomplete='off';
  input.spellcheck=false;
  input.maxLength=512;
  input.placeholder='Paste privately here';
  label.append(input);
  panel.prepend(label);
  function reset(){
    generation++;
    input.value='';
    label.hidden=true;
    panel.hidden=true;
    launch.removeAttribute('href');
    launch.onclick=copy.onclick=input.onkeydown=null;
    command.textContent='';
  }
  if(dialog){
    const close=()=>dialog.close();
    byId('close-connect').onclick=byId('dismiss-connect').onclick=close;
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();
    });
    dialog.addEventListener('close',()=>{
      reset();
      const url=new URL(location.href);
      if(url.searchParams.get('connect')==='1'){
        for(const key of ['connect','event','draw','autoconnect'])url.searchParams.delete(key);
        history.replaceState(null,'',url);
      }
    });
  }
  window.addEventListener('pagehide',()=>{input.value='';});
  // Never put passwords into the site URL, a saved tournament, or a link in the DOM.
  function privateConnection(server){
    const raw=input.value.trim().replace(/^(`{3}|`|\|\|)([\s\S]+)\1$/,'$2').trim();
    if(!raw)throw Error('Paste the password or the connect command from Discord.');
    let parsed;
    if(/^\+?connect\s/i.test(raw)||/^[^\s;]+:\d+\s*;/.test(raw)){
      parsed=parseServerConnection(raw.replace(/^\+/,''));
      if(parsed.serverAddress!==server)throw Error('That command is for a different server. Check the latest Discord post.');
    }else{
      parsed=parseServerConnection(server+'; password "'+raw+'"');
    }
    if(!parsed.serverPassword)throw Error('This match needs a password. Check #private-matches.');
    return parsed;
  }
  async function open(query){
    reset();
    const current=generation;
    status.textContent='Loading match details…';
    if(dialog&&!dialog.open)dialog.showModal();
    try{
      const response=await fetch('tournament.json',{cache:'no-store'});
      if(!response.ok)throw Error('Could not load the match. Please try again.');
      const data=await response.json();
      if(current!==generation)return;
      const event=query.get('event'),draw=query.get('draw');
      if((event&&data.discordEventId!==event)||(draw&&data.serverSetupAt!==draw))
        throw Error('This link is for a different match. Check the latest team announcement.');
      const server=validServerAddress(data.serverAddress||'');
      if(!server)throw Error('The server is not published yet. Try again in a moment.');
      const locked=!!(data.serverRequiresPassword||data.serverPassword);
      const connect=()=>locked?privateConnection(server):{serverAddress:server};
      const target=({serverPassword})=>'steam://connect/'+server+(serverPassword?'/'+encodeURIComponent(serverPassword):'');
      label.hidden=!locked;
      command.textContent=locked?server:serverConnectionCommand(connect());
      status.textContent=locked?'Your password stays on this device and is passed to Steam when you join.':'Your match server is '+server;
      panel.hidden=false;
      if(locked){
        launch.href='#';
        launch.onclick=e=>{
          e.preventDefault();
          try{
            const destination=target(connect());
            input.value='';
            status.textContent='Opening Steam… If needed, paste again and choose Copy connection command.';
            location.href=destination;
          }catch(err){status.textContent=err.message;input.focus();}
        };
        input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();launch.click();}};
        input.focus();
      }else{
        launch.href=target(connect());
        if(query.get('autoconnect')==='1'){
          status.textContent='Opening Steam… If needed, use Open CS2 & connect below.';
          location.href=launch.href;
        }
      }
      copy.onclick=async()=>{
        let value;
        try{value=serverConnectionCommand(connect());}
        catch(err){status.textContent=err.message;input.focus();return;}
        try{
          await navigator.clipboard.writeText(value);
          if(current!==generation)return;
          input.value='';
          status.textContent='Connection command copied. Paste it into the CS2 console.';
        }catch{status.textContent='Clipboard unavailable. Copy the original command from Discord.';}
      };
    }catch(error){if(current===generation)status.textContent=error.message;}
  }
  window.openPrivateMatch=open;
  if(query.get('connect')==='1')return open(query);
})();
