// Application ID from the invitation on https://leetify.com/discord-bot
const leetifyBot='852488592017588255';
function reportText(m){
  const parts=[m.content];
  for(const e of m.embeds||[]){
    parts.push(e.url,e.title,e.description,e.author?.url);
    for(const f of e.fields||[])parts.push(f.value);
  }
  function visit(items){
    for(const item of items||[]){
      parts.push(item.url,item.content);
      visit(item.components);
    }
  }
  visit(m.components);
  return parts.filter(Boolean).join('\n');
}
const link=/https:\/\/(?:www\.)?leetify\.com\/app\/match-details\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?=[/?#>\s)]|$)/ig;
const command=/(?:^|[\s`])connect\s+(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}\s*;\s*password\s+\S/i;

// Keep only timestamps and match identifiers. Never copy server credentials.
function signals(messages,event,at){
  const registered=new Set(event.players.map(p=>p.userId));
  let start=at;
  const matches=new Set();
  for(const m of messages){
    const time=Date.parse(m.timestamp);
    if(!m.author || !(time>=at && time<at+86400000))continue;
    const official=m.author.bot && m.author.id===leetifyBot;
    if(!official && (m.author.bot || m.webhook_id || !registered.has(m.author.id)))continue;
    const text=official?reportText(m):m.content;
    if(!text)continue;
    if(!official && time<at+7200000 && command.test(text) && (start===at || time<start))start=time;
    for(const hit of text.matchAll(link))matches.add(hit[1].toLowerCase());
  }
  return {start,matches:[...matches].slice(0,8)};
}

function discordLookup(client,data,env=process.env){
  let session,after,found;
  return async function lookup(eventId,s){
    const event=data.events.find(e=>e.id===eventId);
    if(!event || !client.isReady())return;
    const channel=client.channels.cache.get(env.LEETIFY_CHANNEL_ID || event.channelId);
    if(!channel || channel.guildId!==env.DISCORD_GUILD_ID)return;
    const open=Date.parse(s.at);
    if(session!==s.id){
      session=s.id;
      after=String((BigInt(open)-1420070400000n)<<22n);
      found={start:open,matches:[]};
    }
    // REST keeps credentials out of the Discord.js message cache.
    const posts=await client.rest.get('/channels/'+channel.id+'/messages',{
      query:new URLSearchParams({after,limit:'100'})
    });
    const batch=signals(posts,event,open);
    for(const m of posts)if(BigInt(m.id)>BigInt(after))after=m.id;
    if(found.start===open)found.start=batch.start;
    found.matches=[...new Set([...batch.matches,...found.matches])].slice(0,8);
    return found;
  };
}
module.exports={signals,discordLookup};
