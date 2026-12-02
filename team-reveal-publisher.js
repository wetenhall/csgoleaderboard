// Only the organiser's browser on the bot PC can reach the publisher port.
window.teamRevealPublisher=(()=>{
  const pending=new Map();
  let running=false;
  async function flush(){
    if(running)return;
    running=true;
    while(pending.size){
      const [id,item]=pending.entries().next().value;
      try{
        item.status.textContent='Connecting to Discord…';
        const response=await fetch('http://127.0.0.1:4181/draw/'+encodeURIComponent(id),{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(item.state),
          credentials:'omit',signal:AbortSignal.timeout(30000)
        });
        if(!response.ok)throw Error(String(response.status));
        item.status.textContent='Broadcasting to Discord';
        if(pending.get(id)===item)pending.delete(id);
      }catch{
        item.status.textContent='Discord broadcast offline. Check the bot and local network access.';
        running=false;
        setTimeout(flush,2000);
        return;
      }
    }
    running=false;
  }
  return {send(id,state,status){pending.set(id,{state,status});void flush();}};
})();
