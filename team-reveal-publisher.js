// Only the organiser's browser on the bot PC can reach the publisher port.
window.teamRevealPublisher=(()=>{
  const pending=new Map();
  let running=false,retry=null,active=null;
  function report(status,message,hint=''){
    if(status.textContent!==message)status.textContent=message;
    status.title=hint;
  }
  async function flush(){
    if(running || retry!==null)return;
    running=true;
    while(pending.size){
      const [id,item]=pending.entries().next().value;
      const controller=new AbortController();
      active={id,controller};
      try{
        if(!item.status.textContent)report(item.status,'Connecting…');
        const response=await fetch('http://127.0.0.1:4181/draw/'+encodeURIComponent(id),{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(item.state),
          credentials:'omit',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
        });
        if(!response.ok)throw Error(String(response.status));
        if(controller.signal.aborted)continue;
        report(item.status,'Discord live');
        if(pending.get(id)===item)pending.delete(id);
      }catch{
        if(controller.signal.aborted)continue;
        report(item.status,'Offline · retrying','Discord broadcast unavailable. Check the bot on this computer and local network access.');
        running=false;
        retry=setTimeout(()=>{retry=null;void flush();},2000);
        return;
      }finally{
        active=null;
      }
    }
    running=false;
  }
  function stop(id,status){
    pending.delete(id);
    if(active?.id===id)active.controller.abort();
    if(!pending.size){clearTimeout(retry);retry=null;}
    report(status,'');
  }
  return {stop,send(id,state,status){pending.set(id,{state,status});void flush();}};
})();
