const {steamRegistrationName}=require('./player-profile.cjs');
const {startCaptainVote,castCaptainVote,captainRanking,closeCaptainVote,resolveCaptainTie,validVote}=require('./captain-vote.cjs');
const {openMapVote,castMapVote,closeMapVote,mapVoteCounts,websiteMapVote}=require('./map-vote.cjs');
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,EmbedBuilder,MessageFlags,ChannelType,PermissionFlagsBits,escapeMarkdown}=require('discord.js');
const {randomUUID,createHash}=require('node:crypto');
const {joinWaitingList,substitutePlayer,upcomingFixtures,recapData,voicePlan}=require('./game-night.cjs');
const {resolveTournament}=require('../app.js');const {applyResult,validateData}=require('../manager.js');const {suggestImportFixtures,importedFixtureResult,importedGameUsage}=require('../fixture-import.js');
function updatePublishedRoster(entry,players,profiles={}){
  entry.players=players.map(p=>p.name);
  if(profiles===null){
    delete entry.steamIds;
    delete entry.playerIds;
    entry.playerIds=Object.fromEntries(players.map(p=>[p.name,p.publicId??null]));
    return;
  }
  const links=players.map(p=>[p.name,profiles[p.userId]||entry.steamIds?.[p.name]]).filter(([,id])=>typeof id==='string');
  if(links.length)entry.steamIds=Object.fromEntries(links);else delete entry.steamIds;
}
function createOperations({cloud,client,data,save,admin,update,serial,refreshImports,env=process.env,request=fetch}){
  const pending=new Map(),status={lastSync:null};
  const channelOrNull=async(guild,id)=>{try{return await guild.channels.fetch(id);}catch(error){if(error.code!==10003)throw error;return null;}};
  const btn=(action,id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('ops:'+action+':'+id).setLabel(label).setStyle(style);
  const row=(...buttons)=>new ActionRowBuilder().addComponents(buttons);
  const gh=async(path,options={})=>{const r=await request('https://api.github.com/repos/'+env.GITHUB_REPOSITORY+'/'+path,{...options,headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok){const e=Error('Repository request failed ('+r.status+'). Refresh and try again.');e.status=r.status;throw e;}return r.status===204?null:r.json();};
  async function read(name){const f=await gh('contents/'+name+'?ref='+encodeURIComponent(env.GITHUB_BRANCH));return {sha:f.sha,data:JSON.parse(Buffer.from(f.content,'base64').toString())};}
  async function write(files,message){
    if(Object.keys(files).length===1){const [name,entry]=Object.entries(files)[0];return gh('contents/'+name,{method:'PUT',body:JSON.stringify({message,branch:env.GITHUB_BRANCH,sha:entry.sha,content:Buffer.from(JSON.stringify(entry.data,null,2)+'\n').toString('base64')})});}
    const ref=await gh('git/ref/heads/'+env.GITHUB_BRANCH),commit=await gh('git/commits/'+ref.object.sha);
    // Ensure the snapshots used for this multi-file change are still current.
    for(const [name,entry] of Object.entries(files)){const current=await read(name);if(current.sha!==entry.sha)throw Error('Saved data changed. Refresh and try again.');}
    const tree=[];for(const [name,entry] of Object.entries(files)){const blob=await gh('git/blobs',{method:'POST',body:JSON.stringify({content:JSON.stringify(entry.data,null,2)+'\n',encoding:'utf-8'})});tree.push({path:name,mode:'100644',type:'blob',sha:blob.sha});}
    const built=await gh('git/trees',{method:'POST',body:JSON.stringify({base_tree:commit.tree.sha,tree})}),next=await gh('git/commits',{method:'POST',body:JSON.stringify({message,tree:built.sha,parents:[ref.object.sha]})});await gh('git/refs/heads/'+env.GITHUB_BRANCH,{method:'PATCH',body:JSON.stringify({sha:next.sha,force:false})});
  }
  const panel=e=>({content:escapeMarkdown(e.title)+'\nWaiting: '+(e.waitingList?.length||0)+' · Withdrawal requests: '+(e.withdrawalRequests?.length||0)+(e.offer?'\nOffer: '+escapeMarkdown(e.offer.name)+(e.offer.acceptedAt?' — accepted; confirm replacement':' — awaiting acceptance'):''),components:[row(btn('refresh',e.id,'Refresh imports'),btn('review',e.id,'Review imports'),btn('status',e.id,'Sync status')),row(btn('offer',e.id,'Offer substitute place'),btn('confirm',e.id,'Confirm substitute'),btn('canceloffer',e.id,'Cancel offer'),btn('skipwait',e.id,'Skip waiting player')),row(btn('sort',e.id,'Sort VC',ButtonStyle.Primary),btn('cleanup',e.id,'Clean up voice channels'),btn('recap',e.id,'Post recap')),row(btn('startvote',e.id,'Start captain vote'),btn('closevote',e.id,'Close captain vote'),btn('cancelvote',e.id,'Cancel captain vote')),row(btn('cancelevent',e.id,'Cancel event',ButtonStyle.Danger))]});
  function candidateMenu(e,action,page=0){const v=validVote(e),candidates=action==='tiepick'?v.candidates.filter(p=>v.eligible.includes(p.userId)&&!v.tiePicks.includes(p.userId)):v.candidates,pages=Math.ceil(candidates.length/25);page=Math.max(0,Math.min(pages-1,page));const rows=[row(new StringSelectMenuBuilder().setCustomId('ops:'+action+':'+e.id+':'+v.id).setPlaceholder(action==='tiepick'?'Choose a tied captain':'Vote for one captain').addOptions(candidates.slice(page*25,page*25+25).map(p=>({label:p.name,value:p.userId}))))],nav=[];const pageAction=action==='tiepick'?'tiepage':'ballot';if(page>0)nav.push(btn(pageAction,e.id+':'+(page-1),'Previous'));if(page<pages-1)nav.push(btn(pageAction,e.id+':'+(page+1),'Next'));if(nav.length)rows.push(row(...nav));return rows;}
  async function refreshVote(e){const v=validVote(e),ranking=captainRanking(e),text=v.status==='confirmed'?'Captains: '+v.captains.map(id=>escapeMarkdown(v.candidates.find(p=>p.userId===id).name)).join(' and '):v.status==='tie'?'Voting closed — an organiser must resolve the tied captain place.':'Registered players: choose one captain. You can change your vote until voting closes.';await syncCard(e,'captainCard',{embeds:[new EmbedBuilder().setTitle('Captain vote · '+e.title).setColor(0xff9b01).setDescription((text+'\n\n'+ranking.slice(0,12).map(p=>escapeMarkdown(p.name)+' · '+p.count+' votes').join('\n')+'\n\n'+Object.keys(v.votes).length+'/'+e.players.length+' players voted').slice(0,3900)).toJSON()],components:v.status==='open'?[row(btn('ballot',e.id,'Vote for captain',ButtonStyle.Primary))]:[],allowedMentions:{parse:[]}});}
  async function publishCaptains(e){const v=validVote(e);if(v.status!=='confirmed')return;if(e.publishedAt){const file=await read('discord-events.json'),entry=file.data.events.find(x=>x.id===e.id);if(!entry)throw Error('The event is no longer on the website.');const names=v.captains.map(id=>v.candidates.find(p=>p.userId===id).name),changed=JSON.stringify(entry.captains)!==JSON.stringify(names);entry.captains=names;if(changed)await write({'discord-events.json':{sha:file.sha,data:file.data}},'Publish voted captains for website captain draft');}await refreshVote(e);}
  async function offer(e,outId=null){
    if(e.offer && !e.offer.acceptedAt && Date.now()-Date.parse(e.offer.createdAt)<10*60000)throw Error('An offer is already pending. Cancel it first.');
    const candidate=e.waitingList?.[0];if(!candidate)throw Error('The waiting list is empty.');
    if(!outId && e.players.length>=e.capacity)throw Error('Select a departing player first.');
    e.offer={token:randomUUID(),userId:candidate.userId,name:candidate.name,outId,createdAt:new Date().toISOString()};save();
    const channel=await client.channels.fetch(e.channelId),message=await channel.messages.fetch(e.messageId);await message.reply({content:'<@'+candidate.userId+'>, a place is available. Accept within 10 minutes; an organiser will confirm the replacement.',components:[row(btn('accept',e.id,'Accept substitute place',ButtonStyle.Success))],allowedMentions:{parse:[],users:[candidate.userId],repliedUser:false}});
  }
  async function sortVoice(e,tournament){
    const guild=await client.guilds.fetch(env.DISCORD_GUILD_ID),me=await guild.members.fetchMe();if(!me.permissions.has(PermissionFlagsBits.ManageChannels)||!me.permissions.has(PermissionFlagsBits.MoveMembers))throw Error('Grant the bot Manage Channels and Move Members, plus View Channel and Connect in the voice category.');
    const plan=voicePlan(tournament,e);
    const channels=await guild.channels.fetch();
    const categories=channels.filter(channel=>channel?.type===ChannelType.GuildCategory && channel.name.trim().toLowerCase()==='custom games');
    if(categories.size!==1)throw Error('Sort VC requires exactly one Discord category named custom games.');
    const category=categories.first();
    if(e.customGamesVoiceCategory!==category.id){e.customGamesVoiceCategory=category.id;save();}
    e.voiceChannels ||= {};let already=0,moved=0,offline=0,unlinked=0;const failures=[];
    const reserved=new Set(Object.values(e.voiceChannels));
    for(const team of plan){
      let channel=e.voiceChannels[team.teamId]?await channelOrNull(guild,e.voiceChannels[team.teamId]):null;
      if(channel && channel.type!==ChannelType.GuildVoice)throw Error('A tracked team channel is no longer a voice channel.');
      if(!channel){
        // Only track rooms created for this event. Cleanup deletes tracked rooms.
        const matches=channels.filter(room=>
          room?.type===ChannelType.GuildVoice && room.parentId===category.id &&
          !reserved.has(room.id) && room.name.trim().toLowerCase()===team.name.trim().toLowerCase() &&
          [...room.members.keys()].every(id=>team.members.includes(id)) &&
          room.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect,PermissionFlagsBits.MoveMembers])
        );
        channel=matches.sort((a,b)=>b.members.size-a.members.size).first();
        if(!channel){
          channel=await guild.channels.create({name:team.name,type:ChannelType.GuildVoice,parent:category.id,reason:'Organiser requested team voice channels'});
          e.voiceChannels[team.teamId]=channel.id;
          save();
        }
        reserved.add(channel.id);
      } else {
        if(channel.parentId!==category.id)await channel.setParent(category.id,{lockPermissions:false,reason:'Move tracked team voice channel into custom games'});
        if(channel.name!==team.name)await channel.setName(team.name);
      }
      if(!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect,PermissionFlagsBits.MoveMembers])){failures.push(team.name+': channel permissions blocked moving');continue;}
      unlinked+=tournament.teams.find(t=>t.id===team.teamId).players.length-team.members.length;
      for(const id of team.members){
        const name=e.players.find(p=>p.userId===id)?.name || 'Player';
        let voice=guild.voiceStates.cache.get(id);
        if(!voice?.channelId && guild.voiceStates.fetch){
          try{voice=await guild.voiceStates.fetch(id,{force:true});}
          catch(err){if(err.status!==404){failures.push(name+' voice status unavailable');continue;}}
        }
        if(!voice?.channelId){offline++;failures.push(name+' is not in voice');continue;}
        if(voice.channelId===channel.id){already++;continue;}
        try{
          const member=await guild.members.fetch(id);
          await member.voice.setChannel(channel,'Organiser clicked Sort VC');
          moved++;
        }catch(err){failures.push(name+' could not move into '+team.name+' ('+(err.code||'Discord error')+')');}
      }
    }return 'Sort VC complete: '+moved+' moved, '+already+' already in place out of '+plan.reduce((n,t)=>n+t.members.length,0)+' linked players, '+offline+' not in voice, '+unlinked+' without a unique Discord registration link.'+(failures.length?'\n'+failures.slice(0,8).join('\n'):'');
  }
  async function cleanup(e){const guild=await client.guilds.fetch(env.DISCORD_GUILD_ID);let removed=0,occupied=0;e.voiceChannels ||= {};const trackedCategories=new Set([e.voiceCategory,e.customGamesVoiceCategory].filter(Boolean));for(const [team,id] of Object.entries(e.voiceChannels)){const channel=await channelOrNull(guild,id);if(!channel){delete e.voiceChannels[team];save();continue;}if(channel.type!==ChannelType.GuildVoice || !trackedCategories.has(channel.parentId))continue;if(channel.members.size){occupied++;continue;}await channel.delete('Organiser requested game-night cleanup');delete e.voiceChannels[team];removed++;save();}if(e.voiceCategory && e.voiceCategory!==e.customGamesVoiceCategory && !Object.keys(e.voiceChannels).length){const category=await guild.channels.fetch(e.voiceCategory).catch(()=>null);if(category && category.type===ChannelType.GuildCategory && !category.children.cache.size){await category.delete('Organiser requested cleanup');delete e.voiceCategory;save();}}return removed+' empty team channels removed; '+occupied+' occupied channels kept.';}
  async function syncCard(e,key,payload){const signature=JSON.stringify(payload),old=e[key];if(old?.signature===signature)return;const channel=await client.channels.fetch(e.channelId),registration=await channel.messages.fetch(e.messageId);let message=old?.id?await channel.messages.fetch(old.id).catch(error=>{if(error.code!==10008)throw error;return null;}):null;if(message)await message.edit(payload);else message=await registration.reply({...payload,allowedMentions:{parse:[],repliedUser:false}});e[key]={id:message.id,signature};save();}
  async function syncMapVote(e){
    const vote=e.mapVote;
    const snapshot=await read('discord-events.json');
    const entry=snapshot.data.events.find(event=>event.id===e.id);
    if(entry?.mapVoteRequest?.id!==vote.id)return;
    if(!vote.result && (Date.now()>=vote.closesAt || vote.ballots.length===vote.voters.length)){closeMapVote(vote);save();}
    const data=websiteMapVote(vote);
    const counts=mapVoteCounts(vote),duel=vote.mode==='duel';
    const summary=vote.result
      ? (duel?'Selected map: **'+escapeMarkdown(vote.result.finalists[0])+'**'+(vote.result.coinFlip?' · Won the tie-break coin flip.':''):
        vote.result.finalists.length?'Case reel: **'+vote.result.finalists.map(escapeMarkdown).join(', ')+'**':'No votes were submitted.')
      : 'Choose one map to lock in your vote. Voting closes <t:'+Math.floor(vote.closesAt/1000)+':R>.';
    const embed=new EmbedBuilder().setTitle(((duel?'Map Duel':'Player Vote')+' · '+e.title).slice(0,256)).setColor(0xff9b01)
      .setDescription(summary+'\n\n'+vote.maps.map((map,i)=>escapeMarkdown(map)+(vote.result?' · '+counts[i]+' vote'+(counts[i]===1?'':'s'):'')).join('\n')+'\n\n'+vote.ballots.length+' / '+vote.voters.length+' players voted.');
    const components=[];
    if(!vote.result){
      components.push(duel?row(...vote.maps.map((map,i)=>btn('mapcast',vote.id+':'+i,map,ButtonStyle.Primary))):
        row(new StringSelectMenuBuilder().setCustomId('ops:mapcast:'+vote.id).setPlaceholder('Choose a map')
          .addOptions(vote.maps.map((map,i)=>({label:map,value:String(i)})))));
      components.push(row(btn('mapclose',vote.id,'Close voting')));
    }
    if(JSON.stringify(entry.mapVoteRequest)!==JSON.stringify(data)){
      entry.mapVoteRequest=data;
      await write({'discord-events.json':snapshot},'Sync Discord map vote');
    }
    await syncCard(e,'mapVoteCard',{embeds:[embed.toJSON()],components,allowedMentions:{parse:[]}});
  }
  async function sync(tournament,e){
    status.lastSync=new Date().toISOString();
    if(tournament.serverAddress){
      const link=new URL('connect.html',env.SITE_URL.endsWith('/')?env.SITE_URL:env.SITE_URL+'/');link.searchParams.set('event',e.id);link.searchParams.set('autoconnect','1');link.searchParams.set('v',createHash('sha256').update(JSON.stringify([tournament.serverAddress,tournament.serverPassword||''])).digest('hex').slice(0,12));
      const map=tournament.format==='single'?tournament.matches[0]?.map:null;
      await syncCard(e,'serverCard',{embeds:[new EmbedBuilder().setTitle('Server ready').setColor(0x57f287).setDescription((escapeMarkdown(e.title)+' · '+tournament.teamSize+'v'+tournament.teamSize+(map?' · '+escapeMarkdown(map):'')+'\n\nConnection details have been added. Click below to open Steam and join the match.').slice(0,3900)).toJSON()],components:[row(new ButtonBuilder().setLabel('Connect to match').setStyle(ButtonStyle.Link).setURL(link.href))],allowedMentions:{parse:[],repliedUser:false}});
    }else if(e.serverCard){const channel=await client.channels.fetch(e.channelId);try{await channel.messages.delete(e.serverCard.id);}catch(error){if(error.code!==10008)throw error;}delete e.serverCard;save();}

    const fixtures=upcomingFixtures(tournament);if(!fixtures && e.fixtureCard){const channel=await client.channels.fetch(e.channelId);try{await channel.messages.delete(e.fixtureCard.id);}catch(error){if(error.code!==10008)throw error;}delete e.fixtureCard;save();}if(fixtures){const description=(fixtures.done?'All fixtures complete.':(fixtures.active?'**Playing now**\n'+escapeMarkdown(fixtures.active)+'\n\n':'')+'**Up next**\n'+(fixtures.next.map(escapeMarkdown).join('\n')||'Waiting for results.')+'\n\n'+fixtures.waiting+' fixtures awaiting qualification.')+'\n\nServer: '+(fixtures.serverReady?'Ready — connection available on the website':'Not added yet');await syncCard(e,'fixtureCard',{embeds:[new EmbedBuilder().setTitle('Next fixtures · '+e.title).setColor(0x70b4cd).setDescription(description.slice(0,3900)).toJSON()],components:[row(new ButtonBuilder().setLabel('View fixtures').setStyle(ButtonStyle.Link).setURL(env.SITE_URL+'#fixtures'))],allowedMentions:{parse:[]}});}
    const recap=recapData(tournament);if(recap)await postRecap(tournament,e,recap);else if(e.recapCard){const channel=await client.channels.fetch(e.channelId);try{await channel.messages.delete(e.recapCard.id);}catch(error){if(error.code!==10008)throw error;}delete e.recapCard;save();}
  }
  async function postRecap(tournament,e,recap=recapData(tournament)){if(!recap)throw Error('Finish every fixture before posting the recap.');const description='🏆 **'+escapeMarkdown(recap.champion)+'**\nFinal: '+recap.final+'\n\n**Podium**\n'+recap.podium.map(p=>p.rank+'. '+escapeMarkdown(p.names)).join('\n')+'\n\n**Final standings · match wins**\n'+recap.standings.map((t,i)=>(i+1)+'. '+escapeMarkdown(t.name)+' · '+t.wins+' wins').join('\n')+'\n\n**Top fragger:** '+escapeMarkdown(recap.topFragger)+'\n**MVP:** '+escapeMarkdown(recap.mvp);await syncCard(e,'recapCard',{embeds:[new EmbedBuilder().setTitle(('Tournament recap · '+e.title).slice(0,256)).setColor(0xff9b01).setDescription(description.slice(0,3900)).toJSON()],allowedMentions:{parse:[]}});}
  async function handle(i){
    if(i.isChatInputCommand()&&i.commandName==='csadmin'){if(!admin(i))throw Error('Only organisers can open these controls.');const events=data.events.filter(e=>!e.cancelledAt).slice(-25).reverse();if(!events.length)throw Error('Create an event with /csgame first.');await i.reply({content:'Private organiser controls — select an event.',components:[row(new StringSelectMenuBuilder().setCustomId('ops:panel:select').setPlaceholder('Select event').addOptions(events.map(e=>({label:e.title.slice(0,100),value:e.id}))))],flags:MessageFlags.Ephemeral});return true;}
    if(!i.customId?.startsWith('ops:'))return false;
    let [,action,id]=i.customId.split(':');if(action==='panel' && i.values?.length)id=i.values[0];
    const mapAction=action==='mapcast'||action==='mapclose';
    const e=data.events.find(e=>mapAction?e.mapVote?.id===id:e.id===id);if(!e)throw Error(mapAction?'This map vote is no longer active.':'Event unavailable.');
    const publicActions=['wait','waitguest','waitsubmit','leavewait','accept','withdrawrequest','ballot','castvote','mapcast'];if(!publicActions.includes(action)&&!admin(i))throw Error('Only event organisers can use this control.');
    const editPanel=['panel','cancelevent','confirmcancel'].includes(action);
    if(e.cancelledAt){
      if(editPanel){await i.deferUpdate();try{await update(e);}catch{ return i.editReply({content:'Event is cancelled, but its registration card could not be updated. Check the bot’s channel permissions.',components:[]});}await i.editReply({content:'This event has already been cancelled. Registration and voting are closed. Create a replacement with /csgame.',components:[]});return true;}
      throw Error('This event has been cancelled.');
    }
    if(['wait','waitguest','waitsubmit'].includes(action)&&!e.publishedAt)throw Error('The waiting list opens after this event is published.');
    if((action==='waitguest' && cloud) || (action==='wait' && !cloud && !data.steamProfiles?.[i.user.id])){await i.showModal(new ModalBuilder().setCustomId('ops:waitsubmit:'+id).setTitle('Join waiting list').addComponents(row(new TextInputBuilder().setCustomId('name').setLabel('Gaming name').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(40).setValue((e.waitingList?.find(p=>p.userId===i.user.id)?.name||i.member.displayName).slice(0,40)))));return true;}
    if(editPanel)await i.deferUpdate();else await i.deferReply({flags:MessageFlags.Ephemeral});await serial(async()=>{
      if(e.cancelledAt)throw Error('This event has been cancelled.');
      if(mapAction){
        const vote=e.mapVote;
        if(vote.id!==id)throw Error('This map vote is no longer active.');
        if(action==='mapcast'){
          if(!e.players.some(player=>player.userId===i.user.id))throw Error('Only registered players can vote.');
          const choice=i.values?.[0] ?? i.customId.split(':')[3];
          if(typeof choice!=='string' || !/^\d+$/.test(choice))throw Error('Choose a map from the ballot.');
          const index=Number(choice);
          castMapVote(vote,i.user.id,index);save();
          await i.editReply('Your vote for '+escapeMarkdown(vote.maps[index])+' is locked in.');
        }else{
          closeMapVote(vote);save();
          await i.editReply('Map voting closed.');
        }
        try{await syncMapVote(e);}catch{console.error('Map vote sync failed. Will retry.');}
        return;
      }
      if(action==='cancelvote'){if(e.publishedAt){const file=await read('discord-events.json'),entry=file.data.events.find(x=>x.id===e.id);if(entry?.captains){delete entry.captains;await write({'discord-events.json':{sha:file.sha,data:file.data}},'Clear cancelled captain vote');}}if(e.captainCard){const channel=await client.channels.fetch(e.channelId);try{await channel.messages.delete(e.captainCard.id);}catch(error){if(error.code!==10008)throw error;}}delete e.captainVote;delete e.captainCard;save();return i.editReply('Captain vote cancelled. You can start a new vote.');}
      if(action==='startvote'){const candidate=structuredClone(e);startCaptainVote(candidate);if(e.publishedAt){const file=await read('discord-events.json'),entry=file.data.events.find(x=>x.id===e.id);if(entry?.captains){delete entry.captains;await write({'discord-events.json':{sha:file.sha,data:file.data}},'Start a fresh captain election');}}e.captainVote=candidate.captainVote;save();await refreshVote(e);return i.editReply('Captain vote opened beneath the registration event.');}
      if(action==='ballot'){const v=validVote(e);if(v.status!=='open')throw Error('Voting is closed.');if(!e.players.some(p=>p.userId===i.user.id))throw Error('Only registered players can vote.');return i.editReply({content:'Choose one captain. The two highest-voted players become captains. Page through the candidates if needed.',components:candidateMenu(e,'castvote',Number(i.customId.split(':')[3])||0)});}
      if(action==='castvote'){if(validVote(e).id!==i.customId.split(':')[3])throw Error('This ballot expired. Open the current vote.');castCaptainVote(e,i.user.id,i.values[0]);save();await refreshVote(e);return i.editReply('Your captain vote was saved. You can change it before voting closes.');}
      if(action==='closevote'){const v=validVote(e);if(v.status==='open')closeCaptainVote(e);save();if(v.status==='confirmed'){await publishCaptains(e);return i.editReply('Captains confirmed. Refresh the Discord event on the site to preselect them in Captain case draft.');}await refreshVote(e);return i.editReply({content:'There is a tie. Choose '+(2-v.tiePicks.length)+' captain(s) from the tied candidates. Higher-voted candidates are already secured.',components:candidateMenu(e,'tiepick')});}
      if(action==='tiepage')return i.editReply({content:'Select a tied captain.',components:candidateMenu(e,'tiepick',Number(i.customId.split(':')[3])||0)});
      if(action==='tiepick'){if(validVote(e).id!==i.customId.split(':')[3])throw Error('This selection expired.');const v=resolveCaptainTie(e,i.values[0]);save();if(v.status==='confirmed'){await publishCaptains(e);return i.editReply('Captains confirmed and sent to the published event.');}return i.editReply({content:'Choose the second tied captain.',components:candidateMenu(e,'tiepick')});}
      if(action==='cancelevent'){const key=randomUUID();pending.set(key,{cancelEvent:e.id,userId:i.user.id,expires:Date.now()+300000});return i.editReply({content:'Cancel '+escapeMarkdown(e.title)+'? This closes registration and voting and removes it from the website event list. Existing published teams and results are kept. Create a replacement with /csgame.',components:[row(btn('confirmcancel',e.id+':'+key,'Confirm cancellation',ButtonStyle.Danger),btn('panel',e.id,'Keep event'))]});}
      if(action==='confirmcancel'){
        const key=i.customId.split(':')[3],confirmation=pending.get(key);
        if(!confirmation || confirmation.cancelEvent!==e.id || confirmation.userId!==i.user.id || confirmation.expires<Date.now())throw Error('Confirmation expired. Open Cancel event again.');
        if(e.publishedAt){const file=await read('discord-events.json'),events=file.data.events.filter(entry=>entry.id!==e.id);if(events.length!==file.data.events.length){file.data.events=events;await write({'discord-events.json':{sha:file.sha,data:file.data}},'Cancel Discord registration event');}}
        e.cancelledAt=new Date().toISOString();delete e.offer;delete e.captainVote;save();pending.delete(key);
        try{await update(e);}catch{ return i.editReply({content:'Event cancelled and removed from the event list, but the registration card could not update. Check the bot’s channel permissions, then use this panel again to retry.',components:[row(btn('panel',e.id,'Refresh cancelled event'))]});}
        if(e.captainCard){const channel=await client.channels.fetch(e.channelId);try{await channel.messages.edit(e.captainCard.id,{content:'Captain vote cancelled — event cancelled.',embeds:[],components:[]});}catch(error){if(error.code!==10008)throw error;}}
        if(e.mapVoteCard){const channel=await client.channels.fetch(e.channelId);try{await channel.messages.edit(e.mapVoteCard.id,{content:'Map vote cancelled.',embeds:[],components:[]});}catch(error){if(error.code!==10008)throw error;}}
        return i.editReply({content:'Event cancelled. Create a new event with /csgame. Existing website teams and results have been kept.',components:[]});
      }
      if(action==='panel')return i.editReply(panel(e));
      if(action==='waitsubmit'||action==='wait'){
        const guest=cloud && action==='waitsubmit';
        const verified=cloud && !guest && await cloud.profile(i.user.id);
        if(cloud && !guest && !verified)return i.editReply(await cloud.login(i.user.id));
        const linked=cloud?null:data.steamProfiles?.[i.user.id];
        const name=verified?verified.display_name:linked?await steamRegistrationName(linked,request):i.fields.getTextInputValue('name');
        joinWaitingList(e,i.user.id,name);if(cloud)e.waitingList.find(p=>p.userId===i.user.id).publicId=guest?null:verified.id;save();await update(e);return i.editReply('You are on the waiting list. Queue position: '+(e.waitingList.findIndex(p=>p.userId===i.user.id)+1)+'.');}
      if(action==='leavewait'){if(e.offer?.userId===i.user.id)delete e.offer;e.waitingList=(e.waitingList||[]).filter(p=>p.userId!==i.user.id);save();await update(e);return i.editReply('Removed from the waiting list.');}
      if(action==='withdrawrequest'){if(!e.players.some(p=>p.userId===i.user.id))throw Error('You are not registered in this event.');e.withdrawalRequests=[...new Set([...(e.withdrawalRequests||[]),i.user.id])];save();await update(e);return i.editReply('Withdrawal requested. An organiser will confirm your replacement; your published slot is kept until then.');}
      if(action==='accept'){if(e.offer?.userId!==i.user.id)throw Error('This offer is for another waiting player.');if(Date.now()-Date.parse(e.offer.createdAt)>600000)throw Error('This offer expired. Ask an organiser to offer the place again.');e.offer.acceptedAt=new Date().toISOString();save();return i.editReply('Place accepted. An organiser must confirm the replacement.');}
      if(action==='skipwait'){if(e.waitingList?.length){const first=e.waitingList.shift();e.waitingList.push(first);if(e.offer?.userId===first.userId)delete e.offer;save();}return i.editReply(panel(e));}
      if(action==='canceloffer'){delete e.offer;save();return i.editReply(panel(e));}
      if(action==='publishwait'){
        if(!e.publishedAt)throw Error('Publish the event first.');const candidate=e.waitingList?.[0];if(!candidate)throw Error('The waiting list is empty.');
        const players=[...e.players].sort((a,b)=>Number((e.withdrawalRequests||[]).includes(b.userId))-Number((e.withdrawalRequests||[]).includes(a.userId))),pages=Math.ceil(players.length/25),page=Math.max(0,Math.min(pages-1,Number(i.customId.split(':')[3])||0)),token=randomUUID();
        pending.set(token,{purpose:'roster',userId:i.user.id,eventId:e.id,inId:candidate.userId,expires:Date.now()+600000});
        const components=[row(new StringSelectMenuBuilder().setCustomId('ops:rosterpick:'+id+':'+token).setPlaceholder('Choose the departing player').addOptions(players.slice(page*25,page*25+25).map(p=>({label:p.name,value:p.userId}))))],navigation=[];
        if(page>0)navigation.push(btn('publishwait',id+':'+(page-1),'Previous'));if(page<pages-1)navigation.push(btn('publishwait',id+':'+(page+1),'Next'));if(navigation.length)components.push(row(...navigation));
        return i.editReply({content:'Publish '+escapeMarkdown(candidate.name)+' from the waiting list. Select who they replace. This updates the event player pool only; recreate teams on the site afterwards. Page '+(page+1)+'/'+pages+'.',components});
      }
      if(action==='rosterpick'){
        const token=i.customId.split(':')[3],entry=pending.get(token);if(!entry||entry.purpose!=='roster'||entry.userId!==i.user.id||entry.eventId!==e.id||entry.expires<Date.now())throw Error('Selection expired. Click Publish waiting player again.');
        const incoming=e.waitingList?.find(p=>p.userId===entry.inId),out=e.players.find(p=>p.userId===i.values[0]);if(!incoming||!out)throw Error('The roster changed. Open Publish waiting player again.');
        const next=structuredClone(e);next.players[next.players.findIndex(p=>p.userId===out.userId)]={userId:incoming.userId,name:incoming.name,...(incoming.publicId!==undefined?{publicId:incoming.publicId}:{})};next.waitingList=next.waitingList.filter(p=>p.userId!==incoming.userId);next.withdrawalRequests=(next.withdrawalRequests||[]).filter(user=>user!==out.userId);delete next.offer;
        const file=await read('discord-events.json'),published=file.data.events.find(event=>event.id===e.id);if(!published)throw Error('This event was removed from the site.');updatePublishedRoster(published,next.players,cloud?null:data.steamProfiles);delete published.captains;delete next.captainVote;
        await write({'discord-events.json':{sha:file.sha,data:file.data}},'Publish waiting player to event roster for team recreation');Object.assign(e,next);delete e.captainVote;delete e.offer;save();pending.delete(token);await update(e);
        return i.editReply(escapeMarkdown(incoming.name)+' replaced '+escapeMarkdown(out.name)+' in the published event roster. After deployment, refresh Discord events on the site, reload this event and recreate the teams. Existing teams and results are unchanged.');
      }
      if(action==='offer'||action==='departpage'){
        if(!e.waitingList?.length)throw Error('No waiting players.');if(e.players.length<e.capacity){await offer(e);return i.editReply('Offered the vacant place to the next waiting player.');}
        const players=[...e.players].sort((a,b)=>Number((e.withdrawalRequests||[]).includes(b.userId))-Number((e.withdrawalRequests||[]).includes(a.userId))),pages=Math.ceil(players.length/25),page=Math.max(0,Math.min(pages-1,Number(i.customId.split(':')[3])||0)),candidates=players.slice(page*25,page*25+25),components=[row(new StringSelectMenuBuilder().setCustomId('ops:depart:'+id).setPlaceholder('Departing player').addOptions(candidates.map(p=>({label:p.name,value:p.userId}))))],navigation=[];
        if(page>0)navigation.push(btn('departpage',id+':'+(page-1),'Previous'));if(page<pages-1)navigation.push(btn('departpage',id+':'+(page+1),'Next'));if(navigation.length)components.push(row(...navigation));
        return i.editReply({content:'Choose the departing player. The first waiting player will be offered the place. Page '+(page+1)+'/'+pages+'. Withdrawal requests appear first.',components});
      }
      if(action==='depart'){await offer(e,i.values[0]);return i.editReply('Substitute offer posted. Wait for acceptance, then use Confirm substitute.');}
      if(action==='confirm'){
        if(!e.offer?.acceptedAt)throw Error('The substitute must accept the offer first.');const incoming=e.waitingList?.find(p=>p.userId===e.offer.userId);if(!incoming)throw Error('The waiting player has left.');
        const t=await read('tournament.json'),files={};let replacement;if(t.data.discordEventId!==e.id && t.data.history?.some(entry=>entry.tournament.discordEventId===e.id))throw Error('This event has already been archived. Start a new event for more games.');
        if(e.offer.outId){const linked=t.data.discordEventId===e.id;replacement=substitutePlayer(linked?t.data:{name:e.title,teams:[],groups:[],matches:[]},e,e.offer.outId,e.offer.userId);if(linked)files['tournament.json']={sha:t.sha,data:replacement.tournament};}
        else {if(e.players.length>=e.capacity)throw Error('The vacant place has been filled.');replacement={event:structuredClone(e)};replacement.event.players.push({userId:incoming.userId,name:incoming.name,...(incoming.publicId!==undefined?{publicId:incoming.publicId}:{})});replacement.event.waitingList=replacement.event.waitingList.filter(p=>p.userId!==incoming.userId);delete replacement.event.offer;}
        if(e.publishedAt){const f=await read('discord-events.json'),entry=f.data.events.find(x=>x.id===e.id);if(!entry)throw Error('The event was removed from the website. Refresh it before substituting.');updatePublishedRoster(entry,replacement.event.players,cloud?null:data.steamProfiles);delete entry.captains;delete replacement.event.captainVote;files['discord-events.json']={sha:f.sha,data:f.data};}
        if(Object.keys(files).length)await write(files,'Confirm organiser-approved substitute');Object.assign(e,replacement.event);delete e.captainVote;delete e.offer;save();await update(e);return i.editReply('Substitute confirmed. Website teams update after deployment. Existing results keep the original players.');
      }
      if(action==='refresh'){await refreshImports();return i.editReply('FACEIT imports refreshed. Changed game lists appear after website deployment.');}
      if(action==='status'){const t=await read('tournament.json');let feed;try{feed=(await read('faceit-games.json')).data;}catch{}return i.editReply('Bot connected.\nLast event sync: '+(status.lastSync||'Not yet')+'\nCurrent event linked: '+(t.data.discordEventId===e.id?'Yes':'No')+'\nFACEIT feed: '+(feed?.updatedAt||'Unavailable')+'\nAvailable games: '+(feed?.games?.length||0)+'\nWaiting players: '+(e.waitingList?.length||0));}
      if(action==='review'){
        if(action==='cleanup')return i.editReply(await cleanup(e));
      const t=(await read('tournament.json')).data;if(t.discordEventId!==e.id)throw Error('This is not the current website event.');const feed=(await read('faceit-games.json')).data;const options=[];
        for(const game of feed.games||[])for(const fixture of suggestImportFixtures(t,game,resolveTournament)){const token=randomUUID();pending.set(token,{userId:i.user.id,eventId:e.id,game,fixtureId:fixture,expires:Date.now()+600000});options.push({label:(fixture.toUpperCase()+' · '+game.map+' · '+game.teams.map(s=>s.score).join('–')).slice(0,100),value:token,description:game.teams.flatMap(s=>s.players.map(p=>p.name)).join(' vs ').slice(0,100)});if(options.length>=25)break;}for(const [key,value] of pending)if(value.expires<Date.now())pending.delete(key);
        if(!options.length)return i.editReply('No linked-name fixture suggestions. Use the website import inbox to link unfamiliar names or choose a fixture manually.');return i.editReply({content:'Select a proposed import to review. Nothing is saved until you confirm.',components:[row(new StringSelectMenuBuilder().setCustomId('ops:preview:'+id).setPlaceholder('Review suggested fixture').addOptions(options.slice(0,25)))]});
      }
      if(action==='preview'||action==='import'){
        const token=action==='preview'?i.values[0]:i.customId.split(':')[3],entry=pending.get(token);if(!entry||entry.userId!==i.user.id||entry.eventId!==e.id||entry.expires<Date.now())throw Error('Review expired. Open Review imports again.');
        const t=await read('tournament.json');if(t.data.discordEventId!==e.id)throw Error('The current tournament changed.');const fixture=resolveTournament(t.data).matches.find(m=>m.id===entry.fixtureId);if(!fixture||fixture.result)throw Error('This fixture has already been played or changed.');const roster=t.data.teams.filter(team=>fixture.ids.includes(team.id)).flatMap(team=>team.players),links=Object.create(null);
        for(const p of entry.game.teams.flatMap(s=>s.players)){const matches=roster.filter(x=>x.name===t.data.importAliases?.faceit?.[p.name.normalize('NFKC').toLowerCase()]);if(matches.length!==1)throw Error('Player links changed. Review on the website.');links[p.name]=matches[0].id;}
        const result=importedFixtureResult(t.data,fixture,entry.game,links);
        if(action==='preview')return i.editReply({content:('Fixture '+fixture.id.toUpperCase()+' · '+entry.game.map+'\n'+entry.game.teams.map(side=>side.players.map(p=>escapeMarkdown(p.name)+' → '+escapeMarkdown(roster.find(x=>x.id===links[p.name]).name)+' · '+p.kills+'/'+p.deaths+'/'+p.assists).join('\n')+'\nScore: '+side.score).join('\n\n')).slice(0,1900),components:[row(new ButtonBuilder().setCustomId('ops:import:'+id+':'+token).setLabel('Confirm import').setStyle(ButtonStyle.Success))]});
        const {next,cleared}=applyResult(t.data,fixture.id,result,resolveTournament);if(cleared.length)throw Error('This import changes playoff results. Review on the website.');await write({'tournament.json':{sha:t.sha,data:next}},'Import organiser-reviewed FACEIT fixture '+fixture.id);pending.delete(token);return i.editReply('Result and player stats imported. Website updates after deployment.');
      }
      const t=(await read('tournament.json')).data;if(t.discordEventId!==e.id)throw Error('Publish this event’s teams on the website first.');
      if(action==='sort')return i.editReply(await sortVoice(e,t));if(action==='cleanup')return i.editReply(await cleanup(e));if(action==='recap'){await postRecap(t,e);return i.editReply('Tournament recap posted or refreshed.');}
    });return true;
  }
  async function syncCaptainRequests(){
    const file=await read('discord-events.json');
    const refresh=file.data.faceitRefreshRequest;
    if(typeof refresh?.id==='string' && file.data.faceitRefreshResult?.id!==refresh.id){
      let error;
      try{if(!env.FACEIT_API_KEY)throw Error('FACEIT is not configured.');await refreshImports();}catch{error='FACEIT import failed. Check the bot configuration and try again.';}
      const latest=await read('discord-events.json');
      if(latest.data.faceitRefreshRequest?.id===refresh.id){
        latest.data.faceitRefreshResult={id:refresh.id,completedAt:new Date().toISOString(),...(error?{error}:{})};
        await write({'discord-events.json':latest},'Complete requested FACEIT refresh');
      }
    }
    for(const e of data.events){
      if(!file.data.deletedEventIds?.includes(e.id) || e.discordDeletedAt)continue;
      // Persist closure before network calls; retry unsuccessful cleanup next sync.
      e.cancelledAt ||= new Date().toISOString();delete e.offer;delete e.captainVote;save();
      const ids=new Set([...(e.teamMessageIds||[]),...Object.values(e.resultMessages||{}).map(m=>m.id),e.captainCard?.id,e.mapVoteCard?.id,e.serverCard?.id,e.fixtureCard?.id,e.recapCard?.id,e.messageId].filter(Boolean));
      const channel=await channelOrNull(client,e.channelId);
      if(channel)for(const id of ids){try{await channel.messages.delete(id);}catch(error){if(error.code!==10008)throw error;}}
      e.discordDeletedAt=new Date().toISOString();save();
    }
    for(const entry of file.data.events){
      const r=entry.captainVoteRequest,e=data.events.find(e=>e.id===entry.id && e.publishedAt && !e.cancelledAt);
      if(e && entry.mapVoteRequest){
        try{
          if(e.mapVote?.id!==entry.mapVoteRequest.id && !entry.mapVoteRequest.result){
            e.mapVote=openMapVote(entry.mapVoteRequest,e.players);save();
          }
          if(e.mapVote?.id===entry.mapVoteRequest.id)await syncMapVote(e);
        }catch{console.error('Map vote sync failed. Will retry.');}
      }
      if(!e || typeof r?.id!=='string' || e.handledCaptainVoteRequest===r.id || !Array.isArray(r.players) || JSON.stringify(r.players)!==JSON.stringify(e.players.map(p=>p.name)))continue;
      if(e.captainVote?.status!=='open' || e.captainVote.roster!==JSON.stringify(e.players.map(p=>[p.userId,p.name])))startCaptainVote(e);
      await refreshVote(e);e.handledCaptainVoteRequest=r.id;save();
    }
  }
  return {read,write,handle,sync,syncCaptainRequests,offer,sortVoice,cleanup};
}
module.exports={createOperations};
